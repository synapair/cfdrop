/**
 * Main-process implementation of `DesktopRpc` (see `ipc-contract.ts`).
 *
 * Almost every method forwards to `CfDropCoreService` from `src/core`, the same service the CLI
 * and the web UI server use, so the desktop app has no Cloudflare logic of its own.
 */

import { BrowserWindow, clipboard, dialog, ipcMain, shell } from "electron";
import type { IpcMainInvokeEvent, OpenDialogOptions } from "electron";
import type { CfDropCoreService } from "../../core/service.ts";
import type { RuntimeInfo, SafeConfigSnapshot } from "../../shared/adapter.ts";
import { APP_VERSION } from "../../shared/constants.ts";
import type { ProgressEvent } from "../../shared/types.ts";
import { IPC_CHANNELS } from "./ipc-contract.ts";
import type { DesktopRpc, RpcMethod, RpcResponse } from "./ipc-contract.ts";
import type { OpenedFilesQueue } from "../../native/host/opened-files.ts";
import { stageLocalFiles } from "../../native/host/opened-files.ts";
import type { QuickShareController } from "../../native/host/quick-share.ts";
import { isAppUrl, isSafeExternalUrl } from "./paths.ts";

/** Each handler receives the IPC event first, then the arguments declared in `DesktopRpc`. */
type Handlers = {
  [M in RpcMethod]: (
    event: IpcMainInvokeEvent,
    ...args: Parameters<DesktopRpc[M]>
  ) => ReturnType<DesktopRpc[M]> | Promise<ReturnType<DesktopRpc[M]>>;
};

interface IpcDependencies {
  service: CfDropCoreService;
  openedFiles: OpenedFilesQueue;
  quickShare: QuickShareController;
  showMainWindow: () => void;
  /** Called after settings are saved (e.g. to relabel the OS menus when the language changes). */
  onSettingsSaved: (config: SafeConfigSnapshot) => void;
}

function runtimeOs(): RuntimeInfo["os"] {
  const platform = process.platform;
  return platform === "darwin" || platform === "win32" ? platform : "linux";
}

function createHandlers({
  service,
  openedFiles,
  quickShare,
  showMainWindow,
  onSettingsSaved,
}: IpcDependencies): Handlers {
  return {
    getRuntimeInfo: () => ({
      platform: "desktop",
      os: runtimeOs(),
      version: APP_VERSION,
      supportsOpenWith: true,
      supportsNativeFilePicker: true,
    }),
    getConfig: () => service.getSafeConfig(),
    updateSettings: async (_event, patch) => {
      const config = await service.updateSettings(patch);
      onSettingsSaved(config);
      return config;
    },
    verifyConnection: () => service.verifyConnection(),
    listAccounts: () => service.listAccounts(),
    listWorkers: () => service.listWorkers(),

    // The service opens the Cloudflare sign-in page in the default browser and waits for the
    // redirect on 127.0.0.1. Bring the app back to the front once that completes.
    loginWithBrowserPkce: async (_event, options) => {
      const result = await service.loginWithBrowserPkce({ clientId: options?.clientId });
      showMainWindow();
      return result;
    },
    startDeviceFlow: (_event, options) => service.startDeviceFlow(options ?? {}),
    pollDeviceFlow: (_event, sessionId) => service.pollDeviceFlow(sessionId),
    cancelDeviceFlow: (_event, sessionId) => service.cancelDeviceFlow(sessionId),
    logout: () => service.logout(),

    uploadFile: (event, taskId, request) => {
      const { source, ...options } = request;
      const onProgress = (progress: ProgressEvent) =>
        event.sender.send(IPC_CHANNELS.progress, taskId, progress);
      if ("localPath" in source) {
        return service.uploadLocalPath({ ...options, filePath: source.localPath }, onProgress);
      }
      return service.uploadBuffer({ ...options, content: source.content }, onProgress);
    },
    deployWorker: (event, taskId, options) =>
      service.deployWorker(options, (progress: ProgressEvent) =>
        event.sender.send(IPC_CHANNELS.progress, taskId, progress),
      ),

    getUploadHistory: () => service.getUploadHistory(),
    clearUploadHistory: () => service.clearUploadHistory(),
    listHostedFiles: (_event, workerName) => service.listHostedFiles(workerName),
    getFileStats: (_event, slug) => service.getFileStats(slug),
    deleteHostedFile: (_event, slug) => service.deleteHostedFile(slug),

    copyText: (_event, text) => clipboard.writeText(String(text)),
    openExternalUrl: async (_event, url) => {
      if (!isSafeExternalUrl(url)) {
        throw new Error(`Refusing to open a non-web URL: ${url}`);
      }
      await shell.openExternal(url);
    },
    pickLocalFiles: async (event) => {
      const window = BrowserWindow.fromWebContents(event.sender);
      const options: OpenDialogOptions = { properties: ["openFile", "multiSelections"] };
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);
      return result.canceled ? [] : stageLocalFiles(result.filePaths, false);
    },
    consumePendingOpenedFiles: (event) =>
      openedFiles.consume((files) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(IPC_CHANNELS.filesOpened, files);
        }
      }),

    getShareJobs: () => quickShare.getJobs(),
    showMainWindow: () => showMainWindow(),
  };
}

export function registerIpcHandlers(deps: IpcDependencies): void {
  const handlers = createHandlers(deps);

  ipcMain.handle(
    IPC_CHANNELS.invoke,
    async (event, method: unknown, args: unknown): Promise<RpcResponse> => {
      // Only the app's own page may call in; never a page it was navigated to.
      if (!event.senderFrame || !isAppUrl(event.senderFrame.url)) {
        return { ok: false, error: "IPC call from an untrusted page was rejected." };
      }
      if (typeof method !== "string" || !Object.hasOwn(handlers, method)) {
        return { ok: false, error: `Unknown method: ${String(method)}` };
      }

      const handler = handlers[method as RpcMethod] as (
        event: IpcMainInvokeEvent,
        ...args: unknown[]
      ) => unknown;
      try {
        const data = await handler(event, ...(Array.isArray(args) ? args : []));
        return { ok: true, data };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
  );
}

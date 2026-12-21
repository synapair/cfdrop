/**
 * Implements the shared `CfDropAdapter` contract for the desktop app on top of `window.cfdrop`,
 * the bridge exposed by `electron/preload.ts`. `@cfdrop/ui` only talks to this adapter.
 */

import type { CfDropAdapter, StagedUploadFile } from "../../shared/adapter.ts";
import type { ProgressEvent } from "../../shared/types.ts";
import type { UploadSource } from "../electron/ipc-contract.ts";

const bridge = window.cfdrop;

let taskCounter = 0;

/** Runs a long task and routes the progress events tagged with its id to `onProgress`. */
async function withProgress<T>(
  run: (taskId: string) => Promise<T>,
  onProgress?: (event: ProgressEvent) => void,
): Promise<T> {
  taskCounter += 1;
  const taskId = `task-${Date.now()}-${taskCounter}`;
  const unsubscribe = bridge.onProgress((id, event) => {
    if (id === taskId) onProgress?.(event);
  });
  try {
    return await run(taskId);
  } finally {
    unsubscribe();
  }
}

/** Prefers reading from disk in the main process; falls back to sending the bytes (pasted images). */
async function resolveUploadSource(file: StagedUploadFile): Promise<UploadSource> {
  const localPath =
    file.localPath || (file.browserFile ? bridge.getPathForFile(file.browserFile) : "");
  if (localPath) {
    return { localPath };
  }
  if (file.browserFile) {
    return { content: new Uint8Array(await file.browserFile.arrayBuffer()) };
  }
  throw new Error(`No data available for ${file.fileName}.`);
}

export function createDesktopAdapter(): CfDropAdapter {
  return {
    getRuntimeInfo: () => bridge.invoke("getRuntimeInfo"),
    getConfig: () => bridge.invoke("getConfig"),
    updateSettings: (patch) => bridge.invoke("updateSettings", patch),
    verifyConnection: () => bridge.invoke("verifyConnection"),
    listAccounts: () => bridge.invoke("listAccounts"),
    listWorkers: () => bridge.invoke("listWorkers"),

    loginWithBrowserPkce: (options) => bridge.invoke("loginWithBrowserPkce", options),
    startDeviceFlow: (options) => bridge.invoke("startDeviceFlow", options),
    pollDeviceFlow: (sessionId) => bridge.invoke("pollDeviceFlow", sessionId),
    cancelDeviceFlow: (sessionId) => bridge.invoke("cancelDeviceFlow", sessionId),
    logout: () => bridge.invoke("logout"),

    async uploadFile(request, onProgress) {
      const { file, ...options } = request;
      const source = await resolveUploadSource(file);
      return withProgress(
        (taskId) =>
          bridge.invoke("uploadFile", taskId, {
            ...options,
            fileName: file.fileName,
            contentType: file.contentType,
            source,
          }),
        onProgress,
      );
    },
    deployWorker: (options, onProgress) =>
      withProgress((taskId) => bridge.invoke("deployWorker", taskId, options), onProgress),

    getUploadHistory: () => bridge.invoke("getUploadHistory"),
    clearUploadHistory: () => bridge.invoke("clearUploadHistory"),
    listHostedFiles: (workerName) => bridge.invoke("listHostedFiles", workerName),
    getFileStats: (slug) => bridge.invoke("getFileStats", slug),
    deleteHostedFile: (slug) => bridge.invoke("deleteHostedFile", slug),

    copyText: (text) => bridge.invoke("copyText", text),
    openExternalUrl: (url) => bridge.invoke("openExternalUrl", url),
    pickLocalFiles: () => bridge.invoke("pickLocalFiles"),
    consumePendingOpenedFiles: () => bridge.invoke("consumePendingOpenedFiles"),
    onExternalFilesOpened: (handler) => bridge.onFilesOpened(handler),
  };
}

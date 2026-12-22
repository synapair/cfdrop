/**
 * Electron main process entry point for the CF Drop desktop app.
 *
 * Responsibilities:
 * - keep a single running instance and route later launches to it
 * - "Open in CF Drop": stage files from the OS in the main window
 * - "Share with CF Drop" (`--share`): upload right away in a small window (see `src/native/host/quick-share.ts`)
 * - register those two commands in the OS file manager (see `src/native/host/shell-integration.ts`); on macOS
 *   they are Finder Quick Actions that message the app (see `listenForQuickActions`)
 * - create windows and the menu, and register the IPC handlers
 *
 * Everything Cloudflare-related lives in `src/core` and is reached through `ipc.ts`.
 */

import { join } from "node:path";
import { BrowserWindow, Notification, app, clipboard, shell, systemPreferences } from "electron";
import { CfDropCoreService } from "../../core/service.ts";
import { createAppTranslator } from "../../shared/app-i18n/index.ts";
import type { AppTranslator } from "../../shared/app-i18n/index.ts";
import { IPC_CHANNELS } from "./ipc-contract.ts";
import { registerIpcHandlers } from "./ipc.ts";
import {
  QUICK_ACTION_NOTIFICATION,
  parseLaunchArgs,
  parseQuickActionMessage,
  quickActionAckName,
} from "../../native/host/launch-args.ts";
import type { LaunchRequest } from "../../native/host/launch-args.ts";
import { installApplicationMenu } from "./menu.ts";
import { OpenedFilesQueue, stageLocalFiles } from "../../native/host/opened-files.ts";
import { isSafeExternalUrl } from "./paths.ts";
import { QuickShareController } from "../../native/host/quick-share.ts";
import { syncShellIntegration } from "../../native/host/shell-integration.ts";
import { createMainWindow, createShareWindow, focusWindow, lockDownSession } from "./window.ts";
import { AUTHOR_NAME, AUTHOR_URL, REPOSITORY_URL } from "../../shared/brand.ts";

/** Arguments after the executable (packaged) or after `electron .` (development). */
function userArgs(argv: readonly string[]): string[] {
  return argv.slice(app.isPackaged ? 1 : 2);
}

const service = new CfDropCoreService({
  openExternalUrl: async (url) => {
    if (isSafeExternalUrl(url)) await shell.openExternal(url);
  },
});
const openedFiles = new OpenedFilesQueue();
let mainWindow: BrowserWindow | null = null;
let shareWindow: BrowserWindow | null = null;
/** Whether the user has opened the main window in this session (see `quitIfDone`). */
let mainWindowOpened = false;
/** Set once files arrive through `open-file` before `ready`. */
let launchHandled = false;

async function translator(): Promise<AppTranslator> {
  const config = await service.getSafeConfig().catch(() => null);
  return createAppTranslator(config?.language);
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
    mainWindowOpened = true;
    // A reload or a new window must ask for pending files again before receiving pushes.
    mainWindow.webContents.on("did-start-loading", () => openedFiles.detach());
    mainWindow.on("closed", () => {
      mainWindow = null;
      openedFiles.detach();
    });
  }
  focusWindow(mainWindow);
}

function showShareWindow(): void {
  if (!shareWindow || shareWindow.isDestroyed()) {
    shareWindow = createShareWindow();
    shareWindow.on("closed", () => {
      shareWindow = null;
      quitIfDone();
    });
  }
  focusWindow(shareWindow);
}

const quickShare = new QuickShareController({
  stageFiles: (paths, cwd) => stageLocalFiles(paths, true, cwd),
  isSignedIn: async () => (await service.getSafeConfig()).hasCredentials,
  upload: (file) =>
    service.uploadLocalPath({
      filePath: file.localPath ?? "",
      fileName: file.fileName,
      contentType: file.contentType,
    }),
  showWindow: showShareWindow,
  publish: (jobs) => {
    if (shareWindow && !shareWindow.isDestroyed()) {
      shareWindow.webContents.send(IPC_CHANNELS.shareJobs, jobs);
    }
  },
  copyToClipboard: (text) => clipboard.writeText(text),
  notify: async ({ succeeded, failed }) => {
    if (!Notification.isSupported()) return;
    const t = await translator();
    const notification =
      failed.length > 0
        ? new Notification({
            title: t("share.notifyFailedTitle"),
            body: t("share.notifyFailedBody", { count: failed.length }),
          })
        : new Notification({
            title: t("share.notifyDoneTitle"),
            body:
              succeeded.length === 1
                ? t("share.notifyDoneBody", { fileName: succeeded[0]?.fileName ?? "" })
                : t("share.notifyDoneMultiBody", { count: succeeded.length }),
          });
    notification.on("click", () => (failed.length > 0 ? showMainWindow() : showShareWindow()));
    notification.show();
  },
  onIdle: () => quitIfDone(),
});

/**
 * Quits once no window is open and nothing is uploading. On macOS the app normally stays in the
 * Dock, so there this only applies when it was started just to share files.
 */
function quitIfDone(): void {
  if (mainWindow || shareWindow || quickShare.isBusy()) return;
  if (process.platform !== "darwin" || !mainWindowOpened) app.quit();
}

function handleLaunch(request: LaunchRequest, cwd?: string): void {
  if (request.share.length > 0) {
    quickShare.enqueue(request.share, cwd);
  }
  if (request.open.length > 0) {
    void openedFiles.add(request.open, cwd);
    showMainWindow();
  }
  if (request.share.length === 0 && request.open.length === 0) {
    showMainWindow();
  }
}

/** macOS: "Share with CF Drop" / "Open in CF Drop" from the Finder Quick Action extensions. */
function listenForQuickActions(): void {
  if (process.platform !== "darwin") return;
  const handled = new Set<string>();
  systemPreferences.subscribeNotification(QUICK_ACTION_NOTIFICATION, (_event, _userInfo, object) => {
    const message = parseQuickActionMessage(object);
    if (!message) return;
    // The extension repeats the message until it sees this answer.
    systemPreferences.postNotification(quickActionAckName(message.id), {}, true);
    if (handled.has(message.id)) return;
    handled.add(message.id);
    handleLaunch(message.request);
  });
}

/** Registers or relabels the file manager menu entries (packaged builds only). */
async function syncOsIntegration(language?: string): Promise<void> {
  if (!app.isPackaged && process.env.CFDROP_SHELL_INTEGRATION !== "1") return;
  const t = createAppTranslator(language ?? (await service.getSafeConfig()).language);
  const exe = process.env.APPIMAGE || app.getPath("exe");
  try {
    await syncShellIntegration(
      {
        platform: process.platform,
        homeDir: app.getPath("home"),
        executablePath: exe,
        // .../CF Drop.app/Contents/MacOS/CF Drop -> .../CF Drop.app
        appBundlePath: process.platform === "darwin" ? join(exe, "..", "..", "..") : undefined,
      },
      { share: t("integration.share"), open: t("integration.open") },
      join(app.getPath("userData"), "shell-integration.json"),
    );
  } catch (err) {
    console.error("Could not register the file manager menu entries:", err);
  }
}

if (!app.requestSingleInstanceLock()) {
  // Another instance is running; it receives our arguments through `second-instance`.
  app.quit();
} else {
  app.setAppUserModelId("dev.cfdrop.app");

  // macOS: files dropped on the Dock icon or opened with "Open With". This can fire before `ready`.
  app.on("open-file", (event, path) => {
    event.preventDefault();
    launchHandled = true;
    void openedFiles.add([path]);
    if (app.isReady()) showMainWindow();
  });

  // A second launch (Explorer / Finder / file manager menu, or opening the app again).
  app.on("second-instance", (_event, argv, workingDirectory) => {
    handleLaunch(parseLaunchArgs(userArgs(argv)), workingDirectory);
  });

  app.whenReady().then(async () => {
    lockDownSession();
    installApplicationMenu();
    app.setAboutPanelOptions({
      applicationName: "CF Drop",
      applicationVersion: app.getVersion(),
      copyright: `Copyright (c) 2026 ${AUTHOR_NAME}. MIT License.`,
      website: AUTHOR_URL,
      credits: `Share files from your own Cloudflare account.\nSource code: ${REPOSITORY_URL}`,
    });

    registerIpcHandlers({
      service,
      openedFiles,
      quickShare,
      showMainWindow,
      onSettingsSaved: (config) => void syncOsIntegration(config.language),
    });

    listenForQuickActions();
    const launch = parseLaunchArgs(userArgs(process.argv));
    if (launch.share.length > 0 || launch.open.length > 0) {
      handleLaunch(launch);
    } else if (launchHandled) {
      showMainWindow(); // Files arrived through `open-file` before `ready`.
    } else if (process.platform === "darwin" && app.isHidden()) {
      // Started hidden: by a Finder Quick Action, whose message follows (the share window then
      // shows the app), or as a hidden login item. Either way, no main window yet; clicking
      // the Dock icon opens it.
    } else {
      showMainWindow();
    }
    void syncOsIntegration();

    // macOS: clicking the Dock icon with no windows open shows the main window.
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) showMainWindow();
    });
  });

  // Keeps running while a quick share is still uploading; `quitIfDone` quits afterwards.
  app.on("window-all-closed", () => quitIfDone());
}

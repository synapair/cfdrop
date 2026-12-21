/**
 * Creates the app's windows with a locked-down renderer: context isolation, sandbox,
 * no Node.js integration, no navigation away from the app, and no permission prompts.
 */

import { BrowserWindow, app, nativeTheme, session, shell } from "electron";
import type { BrowserWindowConstructorOptions } from "electron";
import { APP_DISPLAY_NAME } from "../../shared/constants.ts";
import {
  DEV_SERVER_URL,
  PRELOAD_PATH,
  devServerPageUrl,
  isAppUrl,
  isSafeExternalUrl,
  rendererPagePath,
} from "./paths.ts";
import type { AppPage } from "./paths.ts";

/** Matches `--background` in `src/ui/src/styles/index.css` so windows never flash. */
const BACKGROUND = { light: "#ffffff", dark: "#0b0f24" } as const;

const isMac = process.platform === "darwin";

function openExternally(url: string): void {
  if (isSafeExternalUrl(url)) {
    void shell.openExternal(url);
  }
}

/** Denies camera, microphone, notifications, geolocation, and every other permission request. */
export function lockDownSession(): void {
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) =>
    callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
}

function createSecureWindow(page: AppPage, options: BrowserWindowConstructorOptions): BrowserWindow {
  const window = new BrowserWindow({
    title: APP_DISPLAY_NAME,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? BACKGROUND.dark : BACKGROUND.light,
    autoHideMenuBar: !isMac,
    ...options,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });

  window.once("ready-to-show", () => window.show());

  // Links with target="_blank" and window.open() go to the default browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternally(url);
    return { action: "deny" };
  });

  // Never navigate a window away from the app (e.g. a file dropped outside the UI).
  window.webContents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) {
      event.preventDefault();
      openExternally(url);
    }
  });

  if (DEV_SERVER_URL) {
    void window.loadURL(devServerPageUrl(page));
  } else {
    void window.loadFile(rendererPagePath(page));
  }

  return window;
}

export function createMainWindow(): BrowserWindow {
  return createSecureWindow("index.html", {
    width: 1140,
    height: 780,
    minWidth: 780,
    minHeight: 600,
    // On macOS the web UI draws its own title bar; `TopBar` leaves room for the traffic lights.
    ...(isMac ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 18, y: 18 } } : {}),
  });
}

/** Small window that shows "Share with CF Drop" progress and results. */
export function createShareWindow(): BrowserWindow {
  const window = createSecureWindow("share.html", {
    width: 460,
    height: 340,
    minWidth: 380,
    minHeight: 240,
    maximizable: false,
    fullscreenable: false,
  });
  if (!isMac) window.setMenu(null);
  return window;
}

export function focusWindow(window: BrowserWindow | null): void {
  if (!window || window.isDestroyed()) return;
  // macOS: a Finder Quick Action starts the app hidden (see main.ts); bring it forward now.
  if (process.platform === "darwin") app.focus({ steal: true });
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

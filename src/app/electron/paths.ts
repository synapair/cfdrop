/**
 * Locations of the bundled pages and preload script, and helpers to tell app pages apart from
 * external URLs.
 *
 * Build layout (see `scripts/build-electron.mjs` and `vite.config.ts`):
 *   out/main/index.cjs      <- this code
 *   out/preload/index.cjs
 *   out/renderer/index.html  (main window)
 *   out/renderer/share.html  (quick share window)
 */

import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Set by `npm run dev` so windows load the Vite dev server with hot reload. */
export const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL?.trim() || "";

export const PRELOAD_PATH = join(__dirname, "../preload/index.cjs");
const RENDERER_DIR = join(__dirname, "../renderer");

export type AppPage = "index.html" | "share.html";
const APP_PAGES: readonly AppPage[] = ["index.html", "share.html"];

export function rendererPagePath(page: AppPage): string {
  return join(RENDERER_DIR, page);
}

export function devServerPageUrl(page: AppPage): string {
  return new URL(page === "index.html" ? "/" : `/${page}`, DEV_SERVER_URL).href;
}

const PAGE_FILE_URLS = new Set(APP_PAGES.map((page) => pathToFileURL(rendererPagePath(page)).href));

/** True for the app's own pages (the Vite dev server in development, the bundled HTML otherwise). */
export function isAppUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (DEV_SERVER_URL) {
      return url.origin === new URL(DEV_SERVER_URL).origin;
    }
    url.hash = "";
    url.search = "";
    return PAGE_FILE_URLS.has(url.href);
  } catch {
    return false;
  }
}

/** Only web links may be handed to the OS; this keeps `file:` and custom schemes out. */
export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const { protocol } = new URL(rawUrl);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

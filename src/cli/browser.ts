/**
 * Zero-dependency cross-platform system browser opener for OAuth PKCE login.
 * Silently returns `false` on headless / SSH / container environments where no browser is available.
 */

import { spawn } from "node:child_process";

export function openInBrowser(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    // Avoid trying to open GUI browser over SSH on Linux
    if (process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
      resolve(false);
      return;
    }

    let command: string;
    let args: string[];

    if (process.platform === "darwin") {
      command = "open";
      args = [url];
    } else if (process.platform === "win32") {
      command = "cmd";
      args = ["/c", "start", "", url];
    } else {
      command = "xdg-open";
      args = [url];
    }

    try {
      const child = spawn(command, args, {
        stdio: "ignore",
        detached: true,
      });
      child.on("error", () => resolve(false));
      child.unref();
      resolve(true);
    } catch {
      resolve(false);
    }
  });
}

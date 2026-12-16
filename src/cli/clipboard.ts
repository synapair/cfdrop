/**
 * Cross-platform clipboard copy helper (zero external dependencies).
 *
 * Uses OS-native clipboard utilities:
 * - macOS: `pbcopy`
 * - Linux (Wayland): `wl-copy`
 * - Linux (X11): `xclip -selection clipboard` or `xsel --clipboard --input`
 * - Windows: `clip`
 *
 * Fails gracefully (returns `false`) in headless / CI / SSH environments.
 */

import { spawn } from "node:child_process";

interface ClipboardCommand {
  command: string;
  args: string[];
}

function getClipboardCandidates(platform: NodeJS.Platform): ClipboardCommand[] {
  if (platform === "darwin") {
    return [{ command: "pbcopy", args: [] }];
  }
  if (platform === "win32") {
    return [{ command: "clip", args: [] }];
  }
  // Linux / BSD
  return [
    { command: "wl-copy", args: [] },
    { command: "xclip", args: ["-selection", "clipboard"] },
    { command: "xsel", args: ["--clipboard", "--input"] },
  ];
}

function tryCommand(candidate: ClipboardCommand, text: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const child = spawn(candidate.command, candidate.args, {
        stdio: ["pipe", "ignore", "ignore"],
      });

      child.on("error", () => resolve(false));
      child.on("close", (code) => resolve(code === 0));

      child.stdin.on("error", () => resolve(false));
      child.stdin.end(text, "utf8");
    } catch {
      resolve(false);
    }
  });
}

export async function copyToClipboard(text: string): Promise<boolean> {
  const candidates = getClipboardCandidates(process.platform);
  for (const candidate of candidates) {
    const ok = await tryCommand(candidate, text);
    if (ok) {
      return true;
    }
  }
  return false;
}

/**
 * ANSI color palette, CJK-aware display-width helpers, and CLI formatting utilities.
 */

import { homedir } from "node:os";

// ---------------------------------------------------------------------------
// Color & Styling Helpers
// ---------------------------------------------------------------------------

export function supportsColor(
  stream: NodeJS.WriteStream = process.stdout,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if ("NO_COLOR" in env && env.NO_COLOR !== "") return false;
  if (env.FORCE_COLOR === "0") return false;
  if (env.FORCE_COLOR && env.FORCE_COLOR !== "0") return true;
  if (env.TERM === "dumb") return false;
  return Boolean(stream.isTTY);
}

function wrapAnsi(open: string, close: string) {
  return (text: string): string => {
    if (!supportsColor()) return text;
    return `${open}${text}${close}`;
  };
}

export const style = {
  reset: (s: string) => (supportsColor() ? `\x1b[0m${s}\x1b[0m` : s),
  bold: wrapAnsi("\x1b[1m", "\x1b[22m"),
  dim: wrapAnsi("\x1b[2m", "\x1b[22m"),
  italic: wrapAnsi("\x1b[3m", "\x1b[23m"),
  underline: wrapAnsi("\x1b[4m", "\x1b[24m"),
  brand: wrapAnsi("\x1b[38;5;208m", "\x1b[39m"), // Cloudflare orange
  amber: wrapAnsi("\x1b[38;5;214m", "\x1b[39m"),
  cyan: wrapAnsi("\x1b[38;5;45m", "\x1b[39m"),
  green: wrapAnsi("\x1b[38;5;42m", "\x1b[39m"),
  red: wrapAnsi("\x1b[38;5;203m", "\x1b[39m"),
  yellow: wrapAnsi("\x1b[38;5;221m", "\x1b[39m"),
  gray: wrapAnsi("\x1b[38;5;245m", "\x1b[39m"),
  rail: wrapAnsi("\x1b[38;5;240m", "\x1b[39m"),
  badgeBrand: (s: string) =>
    supportsColor() ? `\x1b[48;5;208m\x1b[38;5;16m\x1b[1m ${s} \x1b[0m` : `[${s}]`,
  badgeGreen: (s: string) =>
    supportsColor() ? `\x1b[48;5;29m\x1b[38;5;255m ${s} \x1b[0m` : `[${s}]`,
  badgeYellow: (s: string) =>
    supportsColor() ? `\x1b[48;5;136m\x1b[38;5;16m ${s} \x1b[0m` : `[${s}]`,
  badgeGray: (s: string) =>
    supportsColor() ? `\x1b[48;5;238m\x1b[38;5;252m ${s} \x1b[0m` : `[${s}]`,
};

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\x1b\[[0-9;]*[a-zA-Z]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

function isWideCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x3247 && cp !== 0x303f) ||
    (cp >= 0x3250 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0xa4c6) ||
    (cp >= 0xa960 && cp <= 0xa97c) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6b) ||
    (cp >= 0xff01 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

/**
 * Compute terminal column width accounting for ANSI escapes, CJK full-width chars, and emojis.
 */
export function displayWidth(text: string): number {
  const plain = stripAnsi(text);
  let width = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0)!;
    // Skip zero-width variation selectors & combining marks
    if (
      cp === 0xfe0f ||
      cp === 0xfe0e ||
      cp === 0x200d ||
      (cp >= 0x0300 && cp <= 0x036f)
    ) {
      continue;
    }
    width += isWideCodePoint(cp) ? 2 : 1;
  }
  return width;
}

export function padEndVisual(text: string, targetWidth: number): string {
  const diff = targetWidth - displayWidth(text);
  return diff > 0 ? text + " ".repeat(diff) : text;
}

// ---------------------------------------------------------------------------
// Formatting & Path Utilities
// ---------------------------------------------------------------------------

export { formatFileSize as formatBytes } from "../../shared/upload-helpers.ts";

export function maskSecret(secret: string, emptyLabel: string = "(not set)"): string {
  if (!secret) return emptyLabel;
  if (secret.length <= 8) return "••••••••";
  return `${secret.slice(0, 4)}••••${secret.slice(-4)}`;
}

/**
 * Normalize file paths entered or dragged-and-dropped into a terminal:
 * - Strips outer single/double quotes (macOS/Linux drag & drop)
 * - Unescapes `\ ` spaces when unquoted
 * - Expands leading `~/` to the user's home directory
 */
export function cleanFilePathInput(raw: string): string {
  let cleaned = raw.trim();
  if (!cleaned) return "";

  const isSingleQuoted = cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2;
  const isDoubleQuoted = cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2;

  if (isSingleQuoted || isDoubleQuoted) {
    cleaned = cleaned.slice(1, -1);
  } else {
    // Unescape common backslash-escaped characters from drag-and-drop (spaces, parens, brackets)
    cleaned = cleaned.replace(/\\([ ()[\]&'"])/g, "$1");
  }

  if (cleaned === "~") {
    return homedir();
  }
  if (cleaned.startsWith("~/")) {
    return `${homedir()}${cleaned.slice(1)}`;
  }
  return cleaned;
}

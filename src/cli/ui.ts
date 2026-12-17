/**
 * Zero-dependency, rich Terminal UI (TUI) toolkit for cfdrop.
 *
 * Features:
 * - ANSI 256-color palette (respects `NO_COLOR`, `TERM=dumb`, and non-TTY streams)
 * - CJK / Emoji display-width aware rounded boxes (`╭─╮│╰─╯`)
 * - Smooth flicker-free arrow-key `selectPrompt`, `confirmPrompt`, `textPrompt`, and masked `passwordPrompt`
 * - Braille animated `Spinner`
 * - Drag-and-drop terminal file path normalizer (`~`, quotes, escaped spaces)
 * - Horizontal bar chart renderer for tracker analytics
 */

import { homedir } from "node:os";
import { emitKeypressEvents } from "node:readline";
import type { Key } from "node:readline";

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

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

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

// ---------------------------------------------------------------------------
// Box, Banner, Key-Value & Bar Chart Renderers
// ---------------------------------------------------------------------------

export interface BoxOptions {
  accent?: "brand" | "green" | "red" | "cyan" | "gray";
  minWidth?: number;
}

export function renderBox(
  title: string,
  lines: string[],
  options: BoxOptions = {},
): string {
  const borderColor =
    options.accent === "green"
      ? style.green
      : options.accent === "red"
        ? style.red
        : options.accent === "cyan"
          ? style.cyan
          : options.accent === "gray"
            ? style.rail
            : style.brand;

  const titleText = title ? ` ${title} ` : "";
  const titleWidth = displayWidth(titleText);
  const contentWidths = lines.map((l) => displayWidth(l));
  const innerWidth = Math.max(
    options.minWidth ?? 44,
    titleWidth + 2,
    ...contentWidths,
  );

  const topDashCount = Math.max(0, innerWidth + 2 - titleWidth - 1);
  const top =
    borderColor("╭─") +
    (title ? style.bold(borderColor(titleText)) : "") +
    borderColor("─".repeat(topDashCount) + "╮");

  const body = lines.map(
    (line) =>
      `${borderColor("│")} ${padEndVisual(line, innerWidth)} ${borderColor("│")}`,
  );

  const bottom = borderColor(`╰${"─".repeat(innerWidth + 2)}╯`);
  return [top, ...body, bottom].join("\n");
}

export function renderKeyValue(rows: Array<[string, string]>): string[] {
  const maxKeyWidth = Math.max(0, ...rows.map(([k]) => displayWidth(k)));
  return rows.map(
    ([k, v]) => `${style.gray(padEndVisual(k, maxKeyWidth))}  ${v}`,
  );
}

export function renderBarChart(
  entries: Array<[string, number]>,
  maxBarWidth: number = 22,
  emptyLabel: string = "(no data)",
): string[] {
  if (entries.length === 0) return [style.gray(emptyLabel)];
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);
  const maxVal = Math.max(1, sorted[0]![1]);
  const total = sorted.reduce((acc, [, v]) => acc + v, 0);
  const maxLabelWidth = Math.max(2, ...sorted.map(([k]) => displayWidth(k)));

  return sorted.map(([label, count]) => {
    const filled = Math.max(1, Math.round((count / maxVal) * maxBarWidth));
    const empty = Math.max(0, maxBarWidth - filled);
    const pct = ((count / total) * 100).toFixed(0).padStart(3, " ");
    return `${style.bold(padEndVisual(label, maxLabelWidth))}  ${style.brand("█".repeat(filled))}${style.rail("░".repeat(empty))}  ${String(count).padStart(4, " ")} ${style.gray(`(${pct}%)`)}`;
  });
}

export function renderBanner(
  version: string,
  statusLine: string,
  tagline: string = "Cloudflare Workers + R2 + Workers KV  ·  Zero External Server",
  appTitle: string = "BYOA Static File Hosting",
): string {
  const title = `${style.badgeBrand("cfdrop")}  ${style.bold(appTitle)} ${style.gray(`v${version}`)}`;
  const subtitle = style.gray(tagline);
  return [
    "",
    `  ${title}`,
    `  ${subtitle}`,
    `  ${statusLine}`,
    "",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Animated Spinner
// ---------------------------------------------------------------------------

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

export class Spinner {
  private message: string;
  private frameIndex = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly stream: NodeJS.WriteStream;
  private readonly interactive: boolean;

  constructor(message: string, stream: NodeJS.WriteStream = process.stderr) {
    this.message = message;
    this.stream = stream;
    this.interactive = Boolean(stream.isTTY) && supportsColor(stream);
  }

  start(): this {
    if (!this.interactive) {
      this.stream.write(`  ... ${this.message}\n`);
      return this;
    }
    this.stream.write("\x1b[?25l"); // hide cursor
    this.render();
    this.timer = setInterval(() => {
      this.frameIndex = (this.frameIndex + 1) % SPINNER_FRAMES.length;
      this.render();
    }, 80);
    return this;
  }

  update(message: string): this {
    this.message = message;
    if (!this.interactive) {
      this.stream.write(`  ... ${this.message}\n`);
    } else {
      this.render();
    }
    return this;
  }

  private render(): void {
    const frame = SPINNER_FRAMES[this.frameIndex]!;
    this.stream.write(`\r\x1b[2K  ${style.brand(frame)} ${this.message}`);
  }

  private clearTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.interactive) {
      this.stream.write("\r\x1b[2K\x1b[?25h");
    }
  }

  succeed(message?: string): void {
    this.clearTimer();
    this.stream.write(`  ${style.green("✔")} ${message ?? this.message}\n`);
  }

  fail(message?: string): void {
    this.clearTimer();
    this.stream.write(`  ${style.red("✖")} ${message ?? this.message}\n`);
  }

  stop(): void {
    this.clearTimer();
  }
}

// ---------------------------------------------------------------------------
// Interactive Prompts (Raw TTY Keypress Handling)
// ---------------------------------------------------------------------------

export class PromptCancelledError extends Error {
  constructor(message: string = "Operation cancelled") {
    super(message);
    this.name = "PromptCancelledError";
  }
}

export function isInteractiveTerminal(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

function writeOut(text: string): void {
  process.stdout.write(text);
}

export interface SelectOption<T> {
  value: T;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export interface SelectPromptOptions<T> {
  message: string;
  options: SelectOption<T>[];
  initialIndex?: number;
  hint?: string;
}

/**
 * Arrow-key interactive single-select menu (↑/↓, j/k, 1-9, Enter, Esc/Ctrl+C).
 */
export function selectPrompt<T>(opts: SelectPromptOptions<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stdin = process.stdin;
    const options = opts.options;
    if (options.length === 0) {
      reject(new Error("selectPrompt requires at least one option."));
      return;
    }

    let cursor = Math.min(
      Math.max(0, opts.initialIndex ?? 0),
      options.length - 1,
    );
    while (options[cursor]?.disabled && cursor < options.length - 1) {
      cursor++;
    }

    let renderedLineCount = 0;

    const render = () => {
      if (renderedLineCount > 0) {
        writeOut(`\x1b[${renderedLineCount}A\x1b[0J`);
      }

      const lines: string[] = [];
      const navHint = opts.hint ?? "↑↓ Move · Enter Select · Esc Back";
      lines.push(`${style.brand("◆")}  ${style.bold(opts.message)} ${style.gray(`(${navHint})`)}`);

      for (let i = 0; i < options.length; i++) {
        const opt = options[i]!;
        const isSelected = i === cursor;
        const bullet = opt.disabled
          ? style.rail("×")
          : isSelected
            ? style.brand("●")
            : style.gray("○");
        const label = opt.disabled
          ? style.gray(opt.label)
          : isSelected
            ? style.bold(style.brand(opt.label))
            : opt.label;
        const hint = opt.hint ? `  ${style.gray(opt.hint)}` : "";
        lines.push(`${style.rail("│")}  ${bullet} ${label}${hint}`);
      }
      lines.push(style.rail("└"));

      writeOut(`${lines.join("\n")}\n`);
      renderedLineCount = lines.length;
    };

    const cleanup = () => {
      stdin.off("keypress", onKeypress);
      if (stdin.isTTY) {
        stdin.setRawMode(false);
      }
      stdin.pause();
      writeOut("\x1b[?25h");
    };

    const finish = (selected: SelectOption<T>) => {
      if (renderedLineCount > 0) {
        writeOut(`\x1b[${renderedLineCount}A\x1b[0J`);
      }
      writeOut(
        `${style.green("◇")}  ${style.gray(opts.message)}  ${style.bold(selected.label)}\n`,
      );
      cleanup();
      resolve(selected.value);
    };

    const cancel = () => {
      if (renderedLineCount > 0) {
        writeOut(`\x1b[${renderedLineCount}A\x1b[0J`);
      }
      cleanup();
      reject(new PromptCancelledError());
    };

    const move = (delta: number) => {
      let next = cursor;
      for (let tries = 0; tries < options.length; tries++) {
        next = (next + delta + options.length) % options.length;
        if (!options[next]?.disabled) {
          cursor = next;
          break;
        }
      }
      render();
    };

    const onKeypress = (str: string | undefined, key: Key) => {
      if (key.ctrl && key.name === "c") {
        cancel();
        return;
      }
      if (key.name === "escape") {
        cancel();
        return;
      }
      if (key.name === "up" || key.name === "k") {
        move(-1);
        return;
      }
      if (key.name === "down" || key.name === "j") {
        move(1);
        return;
      }
      if (key.name === "return") {
        const chosen = options[cursor]!;
        if (!chosen.disabled) {
          finish(chosen);
        }
        return;
      }
      if (str && /^[1-9]$/.test(str)) {
        const idx = Number(str) - 1;
        if (idx < options.length && !options[idx]?.disabled) {
          cursor = idx;
          render();
        }
      }
    };

    emitKeypressEvents(stdin);
    if (stdin.isTTY) {
      stdin.setRawMode(true);
    }
    stdin.resume();
    writeOut("\x1b[?25l");
    stdin.on("keypress", onKeypress);
    render();
  });
}

export interface ConfirmPromptOptions {
  message: string;
  initial?: boolean;
  activeLabel?: string;
  inactiveLabel?: string;
}

/**
 * Interactive Yes/No toggle prompt (←/→, y/n, Tab, Enter, Esc/Ctrl+C).
 */
export function confirmPrompt(opts: ConfirmPromptOptions): Promise<boolean> {
  return new Promise<boolean>((resolve, reject) => {
    const stdin = process.stdin;
    const yesLabel = opts.activeLabel ?? "Yes";
    const noLabel = opts.inactiveLabel ?? "No";
    let value = opts.initial ?? true;
    let renderedLineCount = 0;

    const render = () => {
      if (renderedLineCount > 0) {
        writeOut(`\x1b[${renderedLineCount}A\x1b[0J`);
      }
      const yesPill = value
        ? `${style.brand("●")} ${style.bold(style.brand(yesLabel))}`
        : `${style.gray("○")} ${style.gray(yesLabel)}`;
      const noPill = !value
        ? `${style.brand("●")} ${style.bold(style.brand(noLabel))}`
        : `${style.gray("○")} ${style.gray(noLabel)}`;

      const lines = [
        `${style.brand("◆")}  ${style.bold(opts.message)}`,
        `${style.rail("│")}  ${yesPill}   ${style.rail("/")}   ${noPill}`,
        style.rail("└"),
      ];
      writeOut(`${lines.join("\n")}\n`);
      renderedLineCount = lines.length;
    };

    const cleanup = () => {
      stdin.off("keypress", onKeypress);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      writeOut("\x1b[?25h");
    };

    const finish = (result: boolean) => {
      if (renderedLineCount > 0) {
        writeOut(`\x1b[${renderedLineCount}A\x1b[0J`);
      }
      writeOut(
        `${style.green("◇")}  ${style.gray(opts.message)}  ${style.bold(
          result ? yesLabel : noLabel,
        )}\n`,
      );
      cleanup();
      resolve(result);
    };

    const cancel = () => {
      if (renderedLineCount > 0) {
        writeOut(`\x1b[${renderedLineCount}A\x1b[0J`);
      }
      cleanup();
      reject(new PromptCancelledError());
    };

    const onKeypress = (_str: string | undefined, key: Key) => {
      if ((key.ctrl && key.name === "c") || key.name === "escape") {
        cancel();
        return;
      }
      if (
        key.name === "left" ||
        key.name === "right" ||
        key.name === "tab" ||
        key.name === "h" ||
        key.name === "l"
      ) {
        value = !value;
        render();
        return;
      }
      if (key.name === "y") {
        finish(true);
        return;
      }
      if (key.name === "n") {
        finish(false);
        return;
      }
      if (key.name === "return") {
        finish(value);
      }
    };

    emitKeypressEvents(stdin);
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();
    writeOut("\x1b[?25l");
    stdin.on("keypress", onKeypress);
    render();
  });
}

export interface TextPromptOptions {
  message: string;
  defaultValue?: string;
  placeholder?: string;
  hint?: string;
  emptyLabel?: string;
  validate?: (value: string) => string | undefined | Promise<string | undefined>;
  transform?: (raw: string) => string;
}

/**
 * Interactive single-line text input with validation, default value, and Esc/Ctrl+C cancel.
 */
export async function textPrompt(opts: TextPromptOptions): Promise<string> {
  let errorMsg = "";

  while (true) {
    const raw = await readRawLine({
      message: opts.message,
      defaultValue: opts.defaultValue,
      placeholder: opts.placeholder,
      hint: opts.hint,
      errorMsg,
      masked: false,
    });

    const resolved = raw === "" && opts.defaultValue !== undefined ? opts.defaultValue : raw;
    const finalValue = opts.transform ? opts.transform(resolved) : resolved;

    if (opts.validate) {
      const validationError = await opts.validate(finalValue);
      if (validationError) {
        errorMsg = validationError;
        continue;
      }
    }

    const displayVal = finalValue ? style.bold(finalValue) : style.gray(opts.emptyLabel ?? "(empty)");
    writeOut(`${style.green("◇")}  ${style.gray(opts.message)}  ${displayVal}\n`);
    return finalValue;
  }
}

export interface PasswordPromptOptions {
  message: string;
  placeholder?: string;
  hint?: string;
  allowEmpty?: boolean;
  requiredMessage?: string;
  unchangedLabel?: string;
  validate?: (value: string) => string | undefined;
}

/**
 * Interactive masked input (`•`) for API tokens and file passwords.
 */
export async function passwordPrompt(opts: PasswordPromptOptions): Promise<string> {
  let errorMsg = "";

  while (true) {
    const value = await readRawLine({
      message: opts.message,
      placeholder: opts.placeholder,
      hint: opts.hint,
      errorMsg,
      masked: true,
    });

    if (!opts.allowEmpty && !value) {
      errorMsg = opts.requiredMessage ?? "Please enter a value";
      continue;
    }

    if (opts.validate) {
      const validationError = opts.validate(value);
      if (validationError) {
        errorMsg = validationError;
        continue;
      }
    }

    const displayVal = value
      ? style.bold("•".repeat(Math.min(12, value.length)))
      : style.gray(opts.unchangedLabel ?? "(unchanged)");
    writeOut(`${style.green("◇")}  ${style.gray(opts.message)}  ${displayVal}\n`);
    return value;
  }
}

interface RawLineInternalOptions {
  message: string;
  defaultValue?: string;
  placeholder?: string;
  hint?: string;
  errorMsg?: string;
  masked: boolean;
}

function readRawLine(opts: RawLineInternalOptions): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const stdin = process.stdin;
    let buffer = "";
    let renderedLines = 0;

    const render = () => {
      if (renderedLines > 0) {
        writeOut(`\x1b[${renderedLines}A\x1b[0J`);
      }

      const headerHint = opts.hint ? ` ${style.gray(`(${opts.hint})`)}` : "";
      const defaultTag =
        opts.defaultValue !== undefined && opts.defaultValue !== ""
          ? ` ${style.gray(`[${opts.defaultValue}]`)}`
          : "";
      const shownValue = buffer
        ? opts.masked
          ? "•".repeat(buffer.length)
          : buffer
        : opts.placeholder
          ? style.gray(opts.placeholder)
          : "";

      const lines = [
        `${style.brand("◆")}  ${style.bold(opts.message)}${defaultTag}${headerHint}`,
        `${style.rail("│")}  ${style.brand("›")} ${shownValue}`,
      ];
      if (opts.errorMsg) {
        lines.push(`${style.rail("│")}  ${style.red(`⚠ ${opts.errorMsg}`)}`);
      }
      lines.push(style.rail("└"));

      writeOut(`${lines.join("\n")}\n`);
      renderedLines = lines.length;
    };

    const cleanup = () => {
      stdin.off("keypress", onKeypress);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
    };

    const clearRendered = () => {
      if (renderedLines > 0) {
        writeOut(`\x1b[${renderedLines}A\x1b[0J`);
        renderedLines = 0;
      }
    };

    const onKeypress = (str: string | undefined, key: Key) => {
      if ((key.ctrl && key.name === "c") || key.name === "escape") {
        clearRendered();
        cleanup();
        reject(new PromptCancelledError());
        return;
      }
      if (key.name === "return" || key.name === "enter") {
        clearRendered();
        cleanup();
        resolve(buffer);
        return;
      }
      if (key.name === "backspace") {
        if (buffer.length > 0) {
          // Remove last full Unicode code point cleanly (works for Japanese/emojis)
          const chars = Array.from(buffer);
          chars.pop();
          buffer = chars.join("");
          render();
        }
        return;
      }
      if (key.ctrl && key.name === "u") {
        buffer = "";
        render();
        return;
      }
      if (str && !key.ctrl && !key.meta && !str.startsWith("\x1b")) {
        // Strip accidental newlines from paste
        const sanitized = str.replace(/[\r\n]/g, "");
        if (sanitized) {
          buffer += sanitized;
          render();
        }
      }
    };

    emitKeypressEvents(stdin);
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();
    stdin.on("keypress", onKeypress);
    render();
  });
}

/**
 * Pause briefly waiting for any key before returning to the main menu.
 */
export function pressAnyKey(
  message: string = "Press Enter or any key to return to menu",
): Promise<void> {
  return new Promise<void>((resolve) => {
    const stdin = process.stdin;
    writeOut(`\n  ${style.gray(message)}`);
    emitKeypressEvents(stdin);
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();

    const onKey = () => {
      stdin.off("keypress", onKey);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      writeOut("\r\x1b[2K\n");
      resolve();
    };
    stdin.on("keypress", onKey);
  });
}

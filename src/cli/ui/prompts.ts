/**
 * Zero-dependency interactive TTY prompts (select, confirm, text, password, pressAnyKey).
 */

import { emitKeypressEvents } from "node:readline";
import type { Key } from "node:readline";
import { style } from "./style.ts";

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
      // Only the end of a long value: a wrapped line would break the redraw. Wide characters take
      // two columns.
      const columns = Math.max(20, (process.stdout.columns ?? 80) - 8);
      const visible = Array.from(opts.masked ? "•".repeat(buffer.length) : buffer);
      const limit = /^[\x20-\x7e]*$/.test(buffer) ? columns : Math.floor(columns / 2);
      const shownValue = buffer
        ? visible.slice(-limit).join("")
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

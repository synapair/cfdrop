/**
 * Terminal layout renderers: rounded boxes, key-value tables, bar charts, banner, and spinner.
 */

import { APP_DISPLAY_NAME } from "../../shared/constants.ts";
import { displayWidth, padEndVisual, style, supportsColor } from "./style.ts";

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
  appTitle: string = "Share files from your own Cloudflare account",
): string {
  const title = `${style.badgeBrand(APP_DISPLAY_NAME)}  ${style.bold(appTitle)} ${style.gray(`v${version}`)}`;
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

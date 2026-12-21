/**
 * Turns file paths handed to the app by the OS into staged upload entries, and holds them until
 * the renderer is ready to receive them.
 *
 * Paths arrive from: command-line arguments (Windows/Linux "Open With", Explorer context menu),
 * the macOS `open-file` event (Dock, Finder "Open With"), and second launches of the app.
 *
 * This module has no Electron dependency so it can be unit tested with `node --test`.
 */

import { stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { StagedUploadFile } from "../../shared/adapter.ts";
import { detectMimeType } from "../../shared/mime.ts";

/** Keeps only arguments that look like paths (drops flags such as `--inspect` or macOS `-psn_0_1`). */
export function extractPathArgs(args: readonly string[]): string[] {
  return args.map((arg) => arg.trim()).filter((arg) => arg !== "" && !arg.startsWith("-"));
}

function toFilesystemPath(raw: string): string {
  if (raw.toLowerCase().startsWith("file://")) {
    try {
      return fileURLToPath(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

let stageCounter = 0;

/** Stats each path and returns one entry per regular file (directories and missing paths are skipped). */
export async function stageLocalFiles(
  paths: readonly string[],
  openedFromOs: boolean,
  cwd: string = process.cwd(),
): Promise<StagedUploadFile[]> {
  const seen = new Set<string>();
  const staged: StagedUploadFile[] = [];

  for (const raw of paths) {
    const absolutePath = resolve(cwd, toFilesystemPath(raw.trim()));
    if (!raw.trim() || seen.has(absolutePath)) continue;
    seen.add(absolutePath);

    try {
      const info = await stat(absolutePath);
      if (!info.isFile()) continue;
      const fileName = basename(absolutePath);
      stageCounter += 1;
      staged.push({
        id: `${Date.now()}-${stageCounter}-${fileName}`,
        fileName,
        size: info.size,
        contentType: detectMimeType(fileName),
        localPath: absolutePath,
        openedFromOs,
      });
    } catch {
      // Unreadable or missing path: skip it.
    }
  }

  return staged;
}

/**
 * Buffers files opened from the OS until the renderer has asked for them once
 * (`consumePendingOpenedFiles`), then forwards new ones immediately.
 */
export class OpenedFilesQueue {
  private pending: StagedUploadFile[] = [];
  private deliver: ((files: StagedUploadFile[]) => void) | null = null;

  async add(paths: readonly string[], cwd?: string): Promise<StagedUploadFile[]> {
    const staged = await stageLocalFiles(paths, true, cwd);
    if (staged.length === 0) return staged;
    if (this.deliver) {
      this.deliver(staged);
    } else {
      this.pending.push(...staged);
    }
    return staged;
  }

  /** Called by the renderer once it is mounted; later files are delivered through `deliver`. */
  consume(deliver: (files: StagedUploadFile[]) => void): StagedUploadFile[] {
    this.deliver = deliver;
    const files = this.pending;
    this.pending = [];
    return files;
  }

  /** Called when the renderer reloads, so files are buffered again until it is ready. */
  detach(): void {
    this.deliver = null;
  }
}

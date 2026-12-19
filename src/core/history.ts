/**
 * Persistent local upload history store (`~/.config/cfdrop/history.json`, chmod 0600).
 * Shared across CLI, Desktop GUI, and Local Web App so users can review recent uploads
 * and copy public URLs instantly without round-tripping Cloudflare KV first.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { UploadHistoryEntry } from "../shared/types.ts";

const DEFAULT_MAX_HISTORY_ENTRIES = 200;

export function getUploadHistoryPath(
  env: NodeJS.ProcessEnv = process.env,
  globalConfigPath?: string,
): string {
  if (globalConfigPath) {
    return join(dirname(globalConfigPath), "history.json");
  }
  const xdgConfigHome = env.XDG_CONFIG_HOME?.trim();
  const baseDir = xdgConfigHome || join(homedir(), ".config");
  return join(baseDir, "cfdrop", "history.json");
}

export async function loadUploadHistory(
  filePath: string = getUploadHistoryPath(),
): Promise<UploadHistoryEntry[]> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is UploadHistoryEntry =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as UploadHistoryEntry).slug === "string" &&
        typeof (item as UploadHistoryEntry).publicUrl === "string",
    );
  } catch (err: unknown) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return [];
    }
    return [];
  }
}

export async function saveUploadHistory(
  entries: UploadHistoryEntry[],
  filePath: string = getUploadHistoryPath(),
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(entries, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
}

export async function appendUploadHistory(
  entry: UploadHistoryEntry,
  options: { filePath?: string; maxEntries?: number } = {},
): Promise<UploadHistoryEntry[]> {
  const filePath = options.filePath ?? getUploadHistoryPath();
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_HISTORY_ENTRIES;
  const existing = await loadUploadHistory(filePath);
  const filtered = existing.filter(
    (item) => !(item.slug === entry.slug && item.workerName === entry.workerName),
  );
  const next = [entry, ...filtered].slice(0, maxEntries);
  await saveUploadHistory(next, filePath);
  return next;
}

export async function removeUploadHistoryEntry(
  slug: string,
  options: { workerName?: string; filePath?: string } = {},
): Promise<UploadHistoryEntry[]> {
  const filePath = options.filePath ?? getUploadHistoryPath();
  const existing = await loadUploadHistory(filePath);
  const next = existing.filter((item) => {
    if (item.slug !== slug) return true;
    if (options.workerName && item.workerName !== options.workerName) return true;
    return false;
  });
  await saveUploadHistory(next, filePath);
  return next;
}

export async function clearUploadHistory(
  filePath: string = getUploadHistoryPath(),
): Promise<void> {
  await saveUploadHistory([], filePath);
}

/**
 * Registers "Share with CF Drop" and "Open in CF Drop" in each OS's file manager:
 *
 * - macOS:   Finder Quick Actions, shipped as app extensions inside CF Drop.app
 *            (../macos/QuickActions/QuickAction.swift). Here they are only registered; their titles
 *            follow the macOS language.
 * - Windows: two Explorer context menu verbs under HKCU\Software\Classes\*\shell
 * - Linux:   Nautilus scripts, a Nemo action, and a Dolphin (KDE) service menu
 *
 * Windows and Linux entries are per user, need no admin rights or code signing, and are
 * labelled in the app's language. `syncShellIntegration()` runs at startup and whenever the
 * language changes; it rewrites the entries only when something changed, and removes entries it
 * wrote earlier that are no longer wanted (e.g. a script named in the previous language).
 *
 * The `build*` functions are pure and unit tested; only `syncShellIntegration()` touches disk.
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { SHARE_FLAG } from "./launch-args.ts";

const execFileAsync = promisify(execFile);

export interface ShellLabels {
  share: string;
  open: string;
}

export interface ShellTarget {
  platform: NodeJS.Platform;
  homeDir: string;
  /** Executable to launch: the AppImage or binary on Linux, the .exe on Windows. */
  executablePath: string;
  /** macOS only: path of `CF Drop.app`. */
  appBundlePath?: string;
}

export interface ShellFile {
  path: string;
  content: string;
  executable?: boolean;
}

/** Quotes a value for use inside double quotes in a POSIX shell. */
function shellDoubleQuote(value: string): string {
  return `"${value.replace(/(["\\$`])/g, "\\$1")}"`;
}

// ---------------------------------------------------------------------------------------------
// macOS: Finder Quick Actions are app extensions inside CF Drop.app (../macos/QuickActions), so nothing
// is written here. Earlier versions installed Automator workflows; remove them if present.
// ---------------------------------------------------------------------------------------------

export function legacyMacWorkflows(homeDir: string): string[] {
  const services = join(homeDir, "Library", "Services");
  return [join(services, "CF Drop - Share.workflow"), join(services, "CF Drop - Open.workflow")];
}

/** Registers the bundled extensions with macOS and removes the old Automator workflows. */
async function syncMacIntegration(target: ShellTarget): Promise<void> {
  let removed = false;
  for (const workflow of legacyMacWorkflows(target.homeDir)) {
    if (await stat(workflow).catch(() => null)) {
      await rm(workflow, { recursive: true, force: true });
      removed = true;
    }
  }
  if (removed) {
    await execFileAsync("/System/Library/CoreServices/pbs", ["-update"]).catch(() => undefined);
  }
  if (target.appBundlePath) {
    // LaunchServices normally finds the extensions on first launch; this makes it immediate
    // (e.g. after the app was moved or replaced by an update).
    const plugIns = join(target.appBundlePath, "Contents", "PlugIns");
    const appexes = (await readdir(plugIns).catch(() => [])).filter((name) => name.endsWith(".appex"));
    for (const appex of appexes) {
      await execFileAsync("/usr/bin/pluginkit", ["-a", join(plugIns, appex)]).catch(() => undefined);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Linux: Nautilus (GNOME), Nemo (Cinnamon), Dolphin (KDE)
// ---------------------------------------------------------------------------------------------

/** Quotes an argument for the `Exec` key of a desktop entry. */
function desktopExecQuote(value: string): string {
  return `"${value.replace(/(["`$\\])/g, "\\$1")}"`;
}

/** Desktop entry values cannot contain line breaks. */
function desktopValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ");
}

/** Nautilus script names become menu labels, so they cannot contain a slash. */
function scriptFileName(label: string): string {
  return label.replace(/[/\0]/g, "-");
}

export function buildLinuxFileManagerEntries(target: ShellTarget, labels: ShellLabels): ShellFile[] {
  const data = join(target.homeDir, ".local", "share");
  const exe = target.executablePath;
  const exec = desktopExecQuote(exe);
  const icon = "cfdrop-app";

  const nautilusScript = (args: string) =>
    `#!/bin/sh\n# Added by CF Drop. Removed automatically when no longer needed.\nexec ${shellDoubleQuote(exe)} ${args}\n`;

  const nemoAction = (label: string, args: string) =>
    [
      "[Nemo Action]",
      `Name=${desktopValue(label)}`,
      `Comment=${desktopValue(label)}`,
      `Exec=${exec} ${args}`,
      `Icon-Name=${icon}`,
      "Selection=notnone",
      "Extensions=nodirs;",
      "",
    ].join("\n");

  const dolphinMenu = [
    "[Desktop Entry]",
    "Type=Service",
    "MimeType=application/octet-stream;",
    "Actions=cfdropShare;cfdropOpen;",
    "X-KDE-Priority=TopLevel",
    "",
    "[Desktop Action cfdropShare]",
    `Name=${desktopValue(labels.share)}`,
    `Icon=${icon}`,
    `Exec=${exec} ${SHARE_FLAG} %F`,
    "",
    "[Desktop Action cfdropOpen]",
    `Name=${desktopValue(labels.open)}`,
    `Icon=${icon}`,
    `Exec=${exec} %F`,
    "",
  ].join("\n");

  return [
    {
      path: join(data, "nautilus", "scripts", scriptFileName(labels.share)),
      content: nautilusScript(`${SHARE_FLAG} "$@"`),
      executable: true,
    },
    {
      path: join(data, "nautilus", "scripts", scriptFileName(labels.open)),
      content: nautilusScript(`"$@"`),
      executable: true,
    },
    {
      path: join(data, "nemo", "actions", "cfdrop-share.nemo_action"),
      content: nemoAction(labels.share, `${SHARE_FLAG} %F`),
    },
    { path: join(data, "nemo", "actions", "cfdrop-open.nemo_action"), content: nemoAction(labels.open, "%F") },
    { path: join(data, "kio", "servicemenus", "cfdrop.desktop"), content: dolphinMenu, executable: true },
  ];
}

// ---------------------------------------------------------------------------------------------
// Windows: Explorer context menu (registry, imported with reg.exe)
// ---------------------------------------------------------------------------------------------

const WINDOWS_SHELL_KEY = "HKEY_CURRENT_USER\\Software\\Classes\\*\\shell";
/** Key names written by this module; the NSIS uninstaller removes the same keys. */
export const WINDOWS_VERBS = { share: "CFDrop.Share", open: "CFDrop.Open" } as const;

function regString(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/** Contents of a .reg file that (re)creates both verbs. */
export function buildWindowsRegFile(target: ShellTarget, labels: ShellLabels): string {
  const exe = target.executablePath;
  const verb = (key: string, label: string, args: string) => [
    `[-${WINDOWS_SHELL_KEY}\\${key}]`,
    "",
    `[${WINDOWS_SHELL_KEY}\\${key}]`,
    `@=${regString(label)}`,
    `"Icon"=${regString(`"${exe}",0`)}`,
    // Lets the verb appear for large selections; each file still starts its own process, and the
    // running app collects them into one batch.
    `"MultiSelectModel"="Player"`,
    "",
    `[${WINDOWS_SHELL_KEY}\\${key}\\command]`,
    `@=${regString(`"${exe}" ${args}`)}`,
    "",
  ];
  return [
    "Windows Registry Editor Version 5.00",
    "",
    // Entry written by the earlier installer.
    `[-${WINDOWS_SHELL_KEY}\\cfdrop]`,
    "",
    ...verb(WINDOWS_VERBS.share, labels.share, `${SHARE_FLAG} "%1"`),
    ...verb(WINDOWS_VERBS.open, labels.open, `"%1"`),
  ].join("\r\n");
}

// ---------------------------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------------------------

interface SyncState {
  signature: string;
  files: string[];
}

async function readState(statePath: string): Promise<SyncState | null> {
  try {
    return JSON.parse(await readFile(statePath, "utf8")) as SyncState;
  } catch {
    return null;
  }
}

async function writeFiles(files: readonly ShellFile[]): Promise<void> {
  for (const file of files) {
    await mkdir(dirname(file.path), { recursive: true });
    await writeFile(file.path, file.content, "utf8");
    if (file.executable) await chmod(file.path, 0o755);
  }
}

async function importRegFile(content: string): Promise<void> {
  const regPath = join(tmpdir(), `cfdrop-shell-${process.pid}.reg`);
  // reg.exe expects UTF-16 LE with a byte order mark for non-ASCII labels.
  await writeFile(regPath, Buffer.from(`\ufeff${content}`, "utf16le"));
  try {
    await execFileAsync("reg.exe", ["import", regPath], { windowsHide: true });
  } finally {
    await rm(regPath, { force: true });
  }
}

/**
 * Brings the OS integration in line with the current labels and executable location.
 * Returns true when anything was written.
 */
export async function syncShellIntegration(
  target: ShellTarget,
  labels: ShellLabels,
  statePath: string,
): Promise<boolean> {
  if (target.platform === "darwin") {
    await syncMacIntegration(target);
    await rm(statePath, { force: true }); // Written by versions that installed workflows.
    return true;
  }
  const files = target.platform === "linux" ? buildLinuxFileManagerEntries(target, labels) : [];
  const regFile = target.platform === "win32" ? buildWindowsRegFile(target, labels) : "";
  if (files.length === 0 && !regFile) return false;

  const signature = createHash("sha256")
    .update(JSON.stringify({ files, regFile }))
    .digest("hex");
  const previous = await readState(statePath);
  if (previous?.signature === signature) return false;

  // Remove files from an earlier sync that are no longer part of the set.
  const wanted = new Set(files.map((file) => file.path));
  for (const oldPath of previous?.files ?? []) {
    if (!wanted.has(oldPath)) await rm(oldPath, { force: true });
  }

  await writeFiles(files);
  if (regFile) await importRegFile(regFile);

  await mkdir(dirname(statePath), { recursive: true });
  await writeFile(statePath, JSON.stringify({ signature, files: [...wanted] }, null, 2), "utf8");
  return true;
}

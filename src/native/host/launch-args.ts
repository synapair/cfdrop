/**
 * Parses the command line the app was launched with.
 *
 *   cfdrop-app <files...>          Open the files in the main window ("Open in CF Drop").
 *   cfdrop-app --share <files...>  Upload the files right away ("Share with CF Drop").
 *
 * The Windows and Linux menu entries (`shell-integration.ts`) launch the app with these forms.
 * The macOS Quick Actions send a notification instead; see `parseQuickActionMessage`.
 */

import { extractPathArgs } from "./opened-files.ts";

export const SHARE_FLAG = "--share";

export interface LaunchRequest {
  /** Files to upload immediately with the default settings. */
  share: string[];
  /** Files to stage in the main window. */
  open: string[];
}

export function parseLaunchArgs(args: readonly string[]): LaunchRequest {
  const paths = extractPathArgs(args);
  return args.includes(SHARE_FLAG) ? { share: paths, open: [] } : { share: [], open: paths };
}

// ---------------------------------------------------------------------------------------------
// macOS Finder Quick Actions (../macos/QuickActions/QuickAction.swift)
//
// App extensions run in the App Sandbox, where launch arguments do not reach the app. The
// extension therefore posts a distributed notification whose object is a JSON message, and
// repeats it until the app answers on `quickActionAckName(id)`. Web pages cannot post these,
// unlike a URL scheme.
// ---------------------------------------------------------------------------------------------

export const QUICK_ACTION_NOTIFICATION = "dev.cfdrop.app.quick-action";

export function quickActionAckName(id: string): string {
  return `${QUICK_ACTION_NOTIFICATION}.ack.${id}`;
}

export interface QuickActionMessage {
  id: string;
  request: LaunchRequest;
}

const MAX_QUICK_ACTION_FILES = 1000;

/** Validates the JSON object of a quick action notification. Returns null if it is not one. */
export function parseQuickActionMessage(object: unknown): QuickActionMessage | null {
  if (typeof object !== "string" || object.length > 1_000_000) return null;
  let message: unknown;
  try {
    message = JSON.parse(object);
  } catch {
    return null;
  }
  if (typeof message !== "object" || message === null) return null;
  const { id, action, paths } = message as Record<string, unknown>;
  if (typeof id !== "string" || !/^[0-9A-Fa-f-]{36}$/.test(id)) return null;
  if (action !== "share" && action !== "open") return null;
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > MAX_QUICK_ACTION_FILES) return null;
  if (!paths.every((path) => typeof path === "string" && path.startsWith("/") && !path.includes("\0"))) {
    return null;
  }
  const files = paths as string[];
  return {
    id,
    request: action === "share" ? { share: files, open: [] } : { share: [], open: files },
  };
}

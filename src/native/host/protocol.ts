/**
 * The contract between the native apps and `cfdrop-host`, the small helper process that runs the
 * shared TypeScript core (`src/core`) for them.
 *
 * Transport: one JSON object per line. The app writes requests to the host's stdin and reads
 * responses and events from its stdout; stderr carries logs. The host exits when stdin closes,
 * so it never outlives the app.
 *
 *   -> {"id": 1, "method": "getConfig", "params": {}}
 *   <- {"id": 1, "ok": true, "data": {...}}
 *   <- {"id": 1, "ok": false, "error": "message"}
 *   <- {"event": "progress", "data": {...}}
 *
 * Everything the screens show is prepared here (formatted sizes and dates, validation, URL
 * previews, filtering), so the Swift, Python, and C# code only draws it.
 *
 * To add a method: declare it in `HostRpc` and implement it in `host.ts`. The macOS and
 * Windows clients mirror these shapes in `CoreModels.swift` and `CoreModels.cs`; the Linux client
 * reads the JSON as it is.
 */

import type {
  ConnectionDiagnostics,
  DeployWorkerResponse,
  DeviceFlowStartResult,
  DeviceFlowStatusResult,
  OAuthLoginResult,
  SafeAccountInfo,
  SafeConfigSnapshot,
  SettingsUpdateInput,
  WorkerDiscoveryResult,
} from "../../shared/adapter.ts";
import type { AppMessages } from "../../shared/app-i18n/index.ts";
import type { Locale } from "../../shared/i18n.ts";
import type { FileCategory } from "../../shared/mime.ts";
import type { ProgressEvent } from "../../shared/types.ts";
import type { UploadFormState } from "../../shared/upload-form.ts";
import type { SettingsFieldErrors } from "../../shared/validation.ts";
import type { NativeMessages } from "./i18n.ts";
import type { ShareJob } from "./quick-share.ts";

/** Every text of the app in one language, by key. */
export type HostMessages = AppMessages & NativeMessages;

export interface LocaleOption {
  code: Locale;
  name: string;
}

export interface HostInfo {
  version: string;
  config: SafeConfigSnapshot;
  messages: HostMessages;
  locales: LocaleOption[];
  links: { authorName: string; authorUrl: string; repositoryUrl: string };
}

/** A file waiting in the upload list. */
export interface StagedFileView {
  id: string;
  path: string;
  fileName: string;
  size: number;
  sizeLabel: string;
  /** MIME type without parameters, e.g. `text/plain`. */
  typeLabel: string;
  category: FileCategory;
  isEmpty: boolean;
  openedFromOs: boolean;
}

/** Everything the upload form shows that depends on its current values. */
export interface UploadFormDescription {
  /** Host shown in the page header, e.g. `cfdrop.example.workers.dev`. */
  endpointHost: string;
  /** Public URL preview, split so the slug can be highlighted. */
  previewBase: string;
  previewSlug: string;
  showCustomWorkerInput: boolean;
  workerInvalid: boolean;
  slugInvalid: boolean;
  expiresInvalid: boolean;
}

export interface UploadResultView {
  slug: string;
  fileName: string;
  sizeLabel: string;
  category: FileCategory;
  storageLabel: string;
  publicUrl: string;
  markdown: string;
  passwordProtected: boolean;
  trackingEnabled: boolean;
  r2FallbackUsed: boolean;
}

export interface UploadBatchResult {
  /** Files uploaded before an error, if any, are still listed. */
  results: UploadResultView[];
  error?: string;
}

export type HistorySource = "recent" | "remote";
export type HistoryFilter = "all" | "protected" | "tracked";

export interface HistoryItemView {
  key: string;
  slug: string;
  fileName: string;
  category: FileCategory;
  workerName?: string;
  storageLabel?: string;
  publicUrl: string;
  canOpenUrl: boolean;
  sizeLabel: string;
  dateLabel: string;
  /** Localized "Expires ..." text. */
  expiresLabel?: string;
  expired: boolean;
  passwordProtected: boolean;
  trackingEnabled: boolean;
}

export interface HistoryPage {
  items: HistoryItemView[];
  /** Number of files before the search and filter are applied. */
  total: number;
  /** Entries in the local history (shown on the tab and the navigation badge). */
  recentCount: number;
  metrics: { files: number; volumeLabel: string; protected: number; tracked: number };
}

export interface FileStatsView {
  totalViews: number;
  lastAccessLabel: string;
  countries: Array<{ code: string; count: number; /** 0-1, relative to the top country. */ share: number }>;
  recent: Array<{ country: string; dateLabel: string; detail: string }>;
}

export interface ShareJobView extends ShareJob {
  sizeLabel: string;
  category: FileCategory;
}

/** Sent once a "Share with CF Drop" batch is done. */
export interface ShareFinished {
  /** Links to put on the clipboard, one per line; empty when nothing was uploaded. */
  clipboardText: string;
  title: string;
  body: string;
  failed: boolean;
}

export interface UploadDiscoveryInput {
  subdomain?: string;
  customDomain?: string;
  workers: string[];
}

export interface HostRpc {
  initialize(): HostInfo;
  getMessages(params: { language: Locale }): HostMessages;

  getConfig(): SafeConfigSnapshot;
  updateSettings(patch: SettingsUpdateInput): SafeConfigSnapshot;
  validateSettings(input: SettingsUpdateInput): SettingsFieldErrors;
  verifyConnection(): ConnectionDiagnostics;
  listAccounts(): SafeAccountInfo[];
  listWorkers(): WorkerDiscoveryResult;

  /** Emits `openUrl` with the sign-in page, then waits for the browser to come back. */
  loginWithBrowser(): OAuthLoginResult;
  startDeviceFlow(): DeviceFlowStartResult;
  pollDeviceFlow(params: { sessionId: string }): DeviceFlowStatusResult;
  cancelDeviceFlow(params: { sessionId: string }): null;
  logout(): SafeConfigSnapshot;

  stageFiles(params: { paths: string[]; openedFromOs?: boolean; cwd?: string }): StagedFileView[];
  newUploadForm(): UploadFormState;
  randomSlug(): string;
  randomPassphrase(): string;
  describeUpload(params: {
    form: UploadFormState;
    discovery: UploadDiscoveryInput;
  }): UploadFormDescription;
  upload(params: {
    taskId: string;
    files: Array<{ path: string; fileName: string }>;
    form: UploadFormState;
  }): UploadBatchResult;
  deployWorker(params: {
    taskId: string;
    workerName: string;
    rotateAuthSecret: boolean;
  }): DeployWorkerResponse;

  queryHistory(params: {
    source: HistorySource;
    query?: string;
    filter?: HistoryFilter;
    /** Fetch the hosted file list again instead of using the last one. */
    refresh?: boolean;
  }): HistoryPage;
  clearHistory(): null;
  getFileStats(params: { slug: string }): FileStatsView | null;
  deleteHostedFile(params: { slug: string }): null;

  /** Splits a command line into files to share right away and files to open in the main window. */
  parseLaunchArgs(params: { args: string[] }): { share: string[]; open: string[] };
  /** Starts (or adds to) a quick share. Progress arrives as `shareJobs` events. */
  share(params: { paths: string[]; cwd?: string }): null;
  /** Adds the file manager menu entries for this executable (Windows and Linux). */
  syncShellIntegration(params: { executablePath: string; appBundlePath?: string }): boolean;
}

export interface HostEvents {
  progress: ProgressEvent & { taskId: string };
  /** Open this http(s) address in the default browser. */
  openUrl: { url: string };
  shareJobs: { jobs: ShareJobView[]; busy: boolean };
  shareFinished: ShareFinished;
}

export type HostMethod = keyof HostRpc;
export type HostEmit = <E extends keyof HostEvents>(event: E, data: HostEvents[E]) => void;

export type HostResponse =
  | { id: number; ok: true; data: unknown }
  | { id: number; ok: false; error: string };

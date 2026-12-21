/**
 * The typed contract between the Electron main process and the renderer.
 *
 * - `DesktopRpc` lists every method the renderer may call. The main process implements it in
 *   `ipc.ts`; the renderer calls it through `window.cfdrop.invoke()` (see `preload.ts`).
 * - Upload and deploy progress is pushed back on `IPC_CHANNELS.progress`, tagged with the
 *   `taskId` the renderer passed in.
 * - Files opened from the OS (Dock, "Open With", Explorer context menu, a second launch) are
 *   pushed on `IPC_CHANNELS.filesOpened`.
 * - The quick share window receives its job list on `IPC_CHANNELS.shareJobs`.
 *
 * To add a method: add it to `DesktopRpc`, implement it in `ipc.ts`, and call it from
 * `src/desktop-adapter.ts`. The compiler checks all three sides.
 */

import type {
  AppUploadRequest,
  AppUploadResponse,
  ConnectionDiagnostics,
  DeployWorkerResponse,
  DeviceFlowStartResult,
  DeviceFlowStatusResult,
  HostedFilesResult,
  OAuthLoginResult,
  RuntimeInfo,
  SafeAccountInfo,
  SafeConfigSnapshot,
  SettingsUpdateInput,
  StagedUploadFile,
  WorkerDiscoveryResult,
} from "../../shared/adapter.ts";
import type { ProgressEvent, TrackerSummary, UploadHistoryEntry } from "../../shared/types.ts";

export const IPC_CHANNELS = {
  invoke: "cfdrop:invoke",
  progress: "cfdrop:progress",
  filesOpened: "cfdrop:files-opened",
  shareJobs: "cfdrop:share-jobs",
} as const;

/** One file in the "Share with CF Drop" window (see `quick-share.ts`). */
export interface ShareJob {
  id: string;
  fileName: string;
  size: number;
  status: "queued" | "uploading" | "done" | "failed";
  publicUrl?: string;
  /** Raw error message from the upload. */
  error?: string;
  /** Known failure the renderer translates (takes precedence over `error`). */
  errorCode?: "notSignedIn";
}

/** Where the bytes of an upload come from: a file on disk, or in-memory content (e.g. a pasted image). */
export type UploadSource = { localPath: string } | { content: Uint8Array };

export interface DesktopUploadRequest extends Omit<AppUploadRequest, "file"> {
  fileName: string;
  contentType?: string;
  source: UploadSource;
}

export interface DeployOptions {
  workerName?: string;
  rotateAuthSecret?: boolean;
}

export interface DesktopRpc {
  getRuntimeInfo(): RuntimeInfo;
  getConfig(): SafeConfigSnapshot;
  updateSettings(patch: SettingsUpdateInput): SafeConfigSnapshot;
  verifyConnection(): ConnectionDiagnostics;
  listAccounts(): SafeAccountInfo[];
  listWorkers(): WorkerDiscoveryResult;

  loginWithBrowserPkce(options?: { clientId?: string }): OAuthLoginResult;
  startDeviceFlow(options?: { clientId?: string }): DeviceFlowStartResult;
  pollDeviceFlow(sessionId: string): DeviceFlowStatusResult;
  cancelDeviceFlow(sessionId: string): void;
  logout(): SafeConfigSnapshot;

  uploadFile(taskId: string, request: DesktopUploadRequest): AppUploadResponse;
  deployWorker(taskId: string, options: DeployOptions): DeployWorkerResponse;

  getUploadHistory(): UploadHistoryEntry[];
  clearUploadHistory(): void;
  listHostedFiles(workerName?: string): HostedFilesResult;
  getFileStats(slug: string): TrackerSummary | null;
  deleteHostedFile(slug: string): { deleted: boolean; slug: string };

  copyText(text: string): void;
  openExternalUrl(url: string): void;
  pickLocalFiles(): StagedUploadFile[];
  consumePendingOpenedFiles(): StagedUploadFile[];

  getShareJobs(): ShareJob[];
  showMainWindow(): void;
}

export type RpcMethod = keyof DesktopRpc;
export type RpcArgs<M extends RpcMethod> = Parameters<DesktopRpc[M]>;
export type RpcResult<M extends RpcMethod> = ReturnType<DesktopRpc[M]>;

/** Envelope used on the wire so error messages reach the renderer unchanged. */
export type RpcResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

/** The API exposed to the renderer as `window.cfdrop`. */
export interface DesktopBridge {
  invoke<M extends RpcMethod>(method: M, ...args: RpcArgs<M>): Promise<RpcResult<M>>;
  onProgress(listener: (taskId: string, event: ProgressEvent) => void): () => void;
  onFilesOpened(listener: (files: StagedUploadFile[]) => void): () => void;
  onShareJobs(listener: (jobs: ShareJob[]) => void): () => void;
  /** Absolute path of a dropped or picked `File`, or "" when it has none (e.g. a pasted image). */
  getPathForFile(file: File): string;
}

/**
 * Shared transport / platform adapter contract implemented by:
 * - Native Desktop App (`src/app` via authenticated `127.0.0.1` Go bridge + SSE)
 * - Web App (`src/web` via same-origin `/api/*` BYOA bridge -> `src/core`)
 *
 * `@cfdrop/ui` programs strictly against this interface so Desktop and Web
 * share 100% of screens, validation, state management, and UX.
 */

import type { Locale } from "./i18n.ts";
import type {
  AuthMode,
  FileMetadata,
  ProgressEvent,
  StorageBackend,
  StorageMode,
  TrackerSummary,
  UploadHistoryEntry,
} from "./types.ts";

export type AppPlatform = "desktop" | "web";

export interface RuntimeInfo {
  platform: AppPlatform;
  os?: "darwin" | "win32" | "linux" | "browser";
  version: string;
  supportsOpenWith: boolean;
  supportsNativeFilePicker: boolean;
  /** True when running on a stateless hosted Cloudflare Worker (browser-local config & history). */
  hosted?: boolean;
}

export interface SafeAccountInfo {
  id: string;
  name: string;
}

export interface SafeConfigSnapshot {
  accountId: string;
  authMode: AuthMode;
  hasCredentials: boolean;
  userEmail?: string;
  tokenExpiresAt?: string;
  maskedToken?: string;
  workerName: string;
  r2BucketName: string;
  storageMode: StorageMode;
  kvNamespaceId?: string;
  kvNamespaceTitle: string;
  defaultCache: string;
  defaultTrack: boolean;
  customDomain?: string;
  siteTitle: string;
  language: Locale;
  oauthClientId: string;
  oauthRedirectUri: string;
  loadedSources: string[];
}

export interface SettingsUpdateInput {
  accountId?: string;
  apiToken?: string;
  clearApiToken?: boolean;
  workerName?: string;
  r2BucketName?: string;
  storageMode?: StorageMode;
  kvNamespaceTitle?: string;
  defaultCache?: string;
  defaultTrack?: boolean;
  customDomain?: string;
  siteTitle?: string;
  language?: Locale;
  oauthClientId?: string;
  saveTarget?: "global" | "project";
}

export interface WorkerOption {
  name: string;
  modifiedOn?: string;
  isConfiguredDefault?: boolean;
}

export interface WorkerDiscoveryResult {
  workers: WorkerOption[];
  subdomain?: string;
  customDomain?: string;
  error?: string;
}

export interface ConnectionDiagnostics {
  ok: boolean;
  workers: { ok: boolean; subdomain?: string; error?: string };
  kv: { ok: boolean; count?: number; error?: string };
  r2: {
    ok: boolean;
    notEnabled?: boolean;
    dashboardUrl?: string;
    count?: number;
    error?: string;
  };
}

/**
 * Staged file ready for upload — either backed by a browser `File` object (Web / drag-and-drop)
 * or an OS native filesystem path (Desktop GUI "Open With" or native file dialog).
 */
export interface StagedUploadFile {
  id: string;
  fileName: string;
  size: number;
  contentType: string;
  /** Native absolute path (Native Desktop App / Open With). */
  localPath?: string;
  /** Browser File object (Web App or renderer drag-and-drop). */
  browserFile?: File;
  /** True when injected via OS "Right-click > Open With" or second-instance handoff. */
  openedFromOs?: boolean;
}

export interface AppUploadRequest {
  file: StagedUploadFile;
  workerName: string;
  slug?: string;
  cache: string;
  expires?: string;
  password?: string;
  track: boolean;
  storage?: StorageMode;
  forceDeploy?: boolean;
}

export interface AppUploadResponse {
  publicUrl: string;
  workerBaseUrl: string;
  metadata: FileMetadata;
  effectiveCacheControl: string;
  gatewayDeployed: boolean;
  storageBackend: StorageBackend;
  r2FallbackUsed: boolean;
  historyEntry: UploadHistoryEntry;
}

export interface DeviceFlowStartResult {
  sessionId: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete?: string;
  expiresIn: number;
  interval: number;
}

export interface DeviceFlowStatusResult {
  status: "pending" | "completed" | "error" | "cancelled";
  config?: SafeConfigSnapshot;
  accounts?: SafeAccountInfo[];
  error?: string;
}

export interface OAuthLoginResult {
  config: SafeConfigSnapshot;
  accounts: SafeAccountInfo[];
}

export interface HostedFilesResult {
  files: FileMetadata[];
  workerBaseUrl: string;
  workerName: string;
}

export interface DeployWorkerResponse {
  workerName: string;
  workerBaseUrl: string;
  kvNamespaceId: string;
  r2BucketName?: string;
  storageBackend: StorageBackend;
  r2FallbackUsed: boolean;
}

export interface CfDropAdapter {
  getRuntimeInfo(): Promise<RuntimeInfo>;
  getConfig(): Promise<SafeConfigSnapshot>;
  updateSettings(patch: SettingsUpdateInput): Promise<SafeConfigSnapshot>;
  verifyConnection(): Promise<ConnectionDiagnostics>;
  listAccounts(): Promise<SafeAccountInfo[]>;
  listWorkers(): Promise<WorkerDiscoveryResult>;

  // OAuth 2.0 flows
  loginWithBrowserPkce(options?: { clientId?: string }): Promise<OAuthLoginResult>;
  startDeviceFlow(options?: { clientId?: string }): Promise<DeviceFlowStartResult>;
  pollDeviceFlow(sessionId: string): Promise<DeviceFlowStatusResult>;
  cancelDeviceFlow(sessionId: string): Promise<void>;
  logout(): Promise<SafeConfigSnapshot>;

  // Upload & Gateway operations
  uploadFile(
    request: AppUploadRequest,
    onProgress?: (event: ProgressEvent) => void,
  ): Promise<AppUploadResponse>;
  deployWorker(
    options: { workerName?: string; rotateAuthSecret?: boolean },
    onProgress?: (event: ProgressEvent) => void,
  ): Promise<DeployWorkerResponse>;

  // History & Remote Hosted Files
  getUploadHistory(): Promise<UploadHistoryEntry[]>;
  clearUploadHistory(): Promise<void>;
  listHostedFiles(workerName?: string): Promise<HostedFilesResult>;
  getFileStats(slug: string): Promise<TrackerSummary | null>;
  deleteHostedFile(slug: string): Promise<{ deleted: boolean; slug: string }>;

  // Platform helpers
  copyText(text: string): Promise<void>;
  openExternalUrl(url: string): Promise<void>;
  pickLocalFiles?(): Promise<StagedUploadFile[]>;
  /** Subscribe to files pushed from OS "Right-click > Open With" (Desktop GUI). */
  onExternalFilesOpened?(handler: (files: StagedUploadFile[]) => void): () => void;
  /** Pull any files queued during cold-start before the UI mounted (Desktop GUI). */
  consumePendingOpenedFiles?(): Promise<StagedUploadFile[]>;
}

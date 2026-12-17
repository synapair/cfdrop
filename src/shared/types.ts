/**
 * Shared domain types for cfdrop.
 *
 * Designed to be runtime-agnostic so the same types can be shared across:
 * - Cloudflare Worker (gateway)
 * - Core SDK (Node.js / Bun / Electron / Web UI)
 * - CLI
 */

import type { Locale } from "./i18n.ts";

/** KV key prefix conventions used by both the Core SDK and Gateway Worker. */
export const KV_PREFIX = {
  /** File metadata key: `meta:<slug>` */
  META: "meta:",
  /** File binary payload key when stored in KV fallback mode: `blob:<slug>` */
  BLOB: "blob:",
  /** Individual tracker access log key: `track:event:<slug>:<ts>-<rand>` */
  TRACK_EVENT: "track:event:",
  /** Aggregated tracker summary key: `track:summary:<slug>` */
  TRACK_SUMMARY: "track:summary:",
} as const;

/** Storage backend preference (`auto` uses R2 when enabled and seamlessly falls back to KV <= 25 MB). */
export type StorageMode = "auto" | "r2" | "kv";
export type StorageBackend = "r2" | "kv";

/** Maximum single-value payload size for Cloudflare Workers KV fallback (25 MiB). */
export const KV_MAX_BLOB_BYTES = 25 * 1024 * 1024;

/** Default resource & gateway settings. */
export const DEFAULTS = {
  WORKER_NAME: "cfdrop-gateway",
  R2_BUCKET_NAME: "cfdrop-files",
  KV_NAMESPACE_TITLE: "cfdrop-meta",
  CACHE_CONTROL: "public, max-age=3600",
  COMPATIBILITY_DATE: "2025-01-01",
  COOKIE_NAME: "cf_drop_auth",
  AUTH_COOKIE_TTL_SECONDS: 60 * 60 * 24, // 24 hours
  TRACK_EVENT_TTL_SECONDS: 60 * 60 * 24 * 30, // 30 days
  TRACK_SUMMARY_RECENT_LIMIT: 20,
  GATEWAY_VERSION: "0.1.0",
} as const;

/**
 * File metadata stored in Workers KV under `meta:<slug>`.
 */
export interface FileMetadata {
  /** Normalized public slug (e.g. "a1b2c3d4" or "docs/report.pdf"). */
  slug: string;
  /** Storage backend holding this file's payload ("r2" by default, or "kv" when R2 is not enabled). */
  storage?: StorageBackend;
  /** Object key inside the R2 bucket (when `storage` is "r2" or omitted). */
  r2Key: string;
  /** Key inside Workers KV holding raw binary bytes (when `storage === "kv"`). */
  kvBlobKey?: string;
  /** Original filename for display and Content-Disposition. */
  fileName: string;
  /** MIME type served as Content-Type. */
  contentType: string;
  /** File size in bytes. */
  size: number;
  /**
   * Desired Cache-Control header value when serving the file.
   * Note: If `passwordHash` is set, the Gateway always forces `private, no-store`.
   */
  cacheControl: string;
  /** ISO-8601 UTC timestamp when this file expires. Omit for no expiration. */
  expiresAt?: string;
  /**
   * Salted PBKDF2-SHA256 password hash (`pbkdf2_sha256$<iter>$<saltB64>$<hashB64>`).
   * Plaintext passwords are NEVER stored.
   */
  passwordHash?: string;
  /** Whether lightweight access tracking is enabled for this slug. */
  trackingEnabled: boolean;
  /** ISO-8601 UTC timestamp when the file was uploaded. */
  createdAt: string;
  /** Optional arbitrary user-defined tags/metadata for future GUI/Web UI extensions. */
  customMeta?: Record<string, string>;
}

/**
 * Lightweight access event recorded by the Gateway Worker when tracking is enabled.
 */
export interface TrackerEvent {
  /** ISO-8601 UTC access timestamp. */
  accessedAt: string;
  /** Requested slug. */
  slug: string;
  /** HTTP method (typically GET). */
  method: string;
  /** Two-letter ISO country code from Cloudflare (`request.cf.country` / `CF-IPCountry`). */
  country: string;
  /** Region / state from Cloudflare (`request.cf.region`), if available. */
  region?: string;
  /** Cloudflare datacenter IATA code (`request.cf.colo`), if available. */
  colo?: string;
  /** Truncated User-Agent header. */
  userAgent?: string;
  /** Truncated Referer header. */
  referer?: string;
}

/**
 * Aggregated tracker summary stored under `track:summary:<slug>`.
 */
export interface TrackerSummary {
  slug: string;
  totalViews: number;
  lastAccessedAt: string;
  /** Access count grouped by country code (e.g. { JP: 12, US: 3 }). */
  countries: Record<string, number>;
  /** Most recent access events (capped to DEFAULTS.TRACK_SUMMARY_RECENT_LIMIT). */
  recent: TrackerEvent[];
}

export type AuthMode = "oauth" | "api-token" | "none";

/**
 * Self-managed Cloudflare OAuth 2.0 client settings.
 */
export interface OAuthClientConfig {
  /** OAuth 2.0 Client ID registered in Cloudflare Dashboard (Manage Account > OAuth clients). */
  clientId?: string;
  /** Optional Client Secret (not required for PKCE public clients). */
  clientSecret?: string;
  /** Local callback URI for browser PKCE flow (default: http://127.0.0.1:8976/oauth/callback). */
  redirectUri?: string;
  /** Requested OAuth scopes (defaults to Workers/KV/R2 + account:read + offline_access). */
  scopes?: string[];
  /** OAuth issuer base URL (default: https://dash.cloudflare.com). */
  issuerUrl?: string;
}

/**
 * Persisted OAuth 2.0 session stored privately in `~/.config/cfdrop/oauth-tokens.json` (chmod 0600).
 */
export interface OAuthTokenSet {
  accessToken: string;
  refreshToken?: string;
  /** ISO-8601 UTC timestamp when accessToken expires. */
  expiresAt?: string;
  scope?: string;
  tokenType?: string;
  userEmail?: string;
  clientId: string;
  issuerUrl: string;
  obtainedAt: string;
}

/**
 * Raw configuration file shape (global or project-level).
 * All fields are optional so layers can be merged cleanly.
 */
export interface CfDropConfigFile {
  accountId?: string;
  apiToken?: string;
  oauth?: OAuthClientConfig;
  workerName?: string;
  r2BucketName?: string;
  /** Storage backend preference: "auto" (default), "r2", or "kv". */
  storageMode?: StorageMode;
  kvNamespaceId?: string;
  kvNamespaceTitle?: string;
  defaultCache?: string;
  defaultTrack?: boolean;
  /** Optional custom base URL (e.g. "https://files.example.com") instead of workers.dev. */
  customDomain?: string;
  /** Optional Worker compatibility_date override. */
  compatibilityDate?: string;
  /** Optional title shown on Gateway password/status pages. */
  siteTitle?: string;
  /** Display language for CLI and Gateway default fallback (default: "en"). */
  language?: Locale;
}

/**
 * Fully resolved runtime configuration after merging CLI > Env > Project > Global > Defaults.
 */
export interface ResolvedConfig {
  accountId: string;
  apiToken: string;
  /** Resolved authentication mode ("api-token", "oauth", or "none"). */
  authMode: AuthMode;
  /** OAuth 2.0 client configuration (for login & token refresh). */
  oauth: Required<Pick<OAuthClientConfig, "clientId" | "redirectUri" | "scopes" | "issuerUrl">> & {
    clientSecret?: string;
  };
  /** Loaded OAuth session (when logged in via `cfdrop login`). */
  oauthTokens?: OAuthTokenSet;
  /** Path where OAuth tokens are persisted (`~/.config/cfdrop/oauth-tokens.json`). */
  oauthTokenPath: string;
  workerName: string;
  r2BucketName: string;
  /** Storage backend preference ("auto" seamlessly falls back to KV when R2 is not enabled). */
  storageMode: StorageMode;
  kvNamespaceId?: string;
  kvNamespaceTitle: string;
  defaultCache: string;
  defaultTrack: boolean;
  customDomain?: string;
  compatibilityDate: string;
  siteTitle: string;
  /** Active display language (default: "en"). */
  language: Locale;
  /** Paths of config files that were loaded (helpful for debugging / GUI settings). */
  loadedSources: string[];
}

/**
 * Progress event emitted by Core SDK operations so CLI, GUI, or Web UI can display status.
 */
export interface ProgressEvent {
  step:
    | "resolve-resources"
    | "provision-kv"
    | "provision-r2"
    | "generate-worker"
    | "deploy-worker"
    | "enable-subdomain"
    | "upload-r2"
    | "write-metadata"
    | "complete";
  message: string;
}

export type ProgressCallback = (event: ProgressEvent) => void;

/**
 * Local upload history entry shared across CLI, Desktop GUI, and Web App.
 */
export interface UploadHistoryEntry {
  id: string;
  slug: string;
  publicUrl: string;
  workerName: string;
  fileName: string;
  contentType: string;
  size: number;
  storageBackend: StorageBackend;
  cacheControl: string;
  effectiveCacheControl: string;
  expiresAt?: string;
  passwordProtected: boolean;
  trackingEnabled: boolean;
  uploadedAt: string;
  /** Original local file path (populated when uploaded via CLI or Desktop GUI). */
  sourcePath?: string;
}

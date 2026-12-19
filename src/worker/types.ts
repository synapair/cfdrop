/**
 * Environment bindings and Cloudflare Workers runtime types for the CF Drop Worker.
 */

export type {
  CfRequestProperties,
  ExecutionContextLike,
  KVListResult,
  KVNamespaceLike,
  KVPutOptions,
  R2BucketLike,
  R2ObjectBodyLike,
  R2ObjectLike,
  WorkersRequest,
} from "./cf-types.ts";

import type { KVNamespaceLike, R2BucketLike } from "./cf-types.ts";

export interface WorkerEnv {
  /** Workers KV namespace storing file metadata (`meta:*`), optional KV blobs (`blob:*`), and tracker logs (`track:*`). */
  META_KV: KVNamespaceLike;
  /** Cloudflare R2 bucket storing raw file payloads (optional when running in KV-only fallback mode). */
  FILES_BUCKET?: R2BucketLike;
  /** Secret key (`secret_text` binding) used to sign & verify password auth cookies via HMAC-SHA256. */
  AUTH_SECRET: string;
  /** Optional site title override shown on password/status HTML pages (default: "CF Drop"). */
  SITE_TITLE?: string;
  /** Optional default fallback language ("en", "ja", "zh", "ko", "es", "fr", "de"). Default: "en". */
  DEFAULT_LANG?: string;
  /** Optional status code for expired links ("404" by default, or "410"). */
  EXPIRED_STATUS_CODE?: string;
}

/** Backwards-compatible alias for `WorkerEnv`. */
export type GatewayEnv = WorkerEnv;

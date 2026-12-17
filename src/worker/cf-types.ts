/**
 * Minimal Cloudflare Workers runtime interface definitions.
 *
 * Keeping these lightweight interfaces locally allows `src/worker/gateway.ts`
 * to typecheck cleanly both with `@cloudflare/workers-types` installed AND
 * in zero-dependency Node.js/Bun environments (including unit tests).
 */

export interface CfRequestProperties {
  country?: string;
  region?: string;
  regionCode?: string;
  city?: string;
  colo?: string;
  asn?: number;
  timezone?: string;
}

export interface WorkersRequest extends Request {
  readonly cf?: CfRequestProperties;
}

export interface KVPutOptions {
  expiration?: number;
  expirationTtl?: number;
  metadata?: Record<string, unknown>;
}

export interface KVListResult {
  keys: Array<{ name: string; expiration?: number; metadata?: unknown }>;
  list_complete: boolean;
  cursor?: string;
}

export interface KVNamespaceLike {
  get(key: string, type?: "text"): Promise<string | null>;
  get<T = unknown>(key: string, type: "json"): Promise<T | null>;
  get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
  put(key: string, value: string | ArrayBuffer | ArrayBufferView, options?: KVPutOptions): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<KVListResult>;
}

export interface R2ObjectLike {
  readonly key: string;
  readonly size: number;
  readonly etag: string;
  readonly httpEtag: string;
  readonly httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
    contentDisposition?: string;
  };
}

export interface R2ObjectBodyLike extends R2ObjectLike {
  readonly body: ReadableStream | Uint8Array | string | null;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2BucketLike {
  get(key: string): Promise<R2ObjectBodyLike | null>;
  head(key: string): Promise<R2ObjectLike | null>;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

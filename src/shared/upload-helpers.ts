/**
 * Runtime-agnostic upload preparation, URL construction, and validation helpers
 * shared across CLI, Core SDK, Desktop GUI, and Web App.
 */

import { hashPassword } from "./crypto.ts";
import { detectMimeType } from "./mime.ts";
import {
  generateRandomSlug,
  normalizeSlug,
  parseCacheControl,
  parseExpiration,
} from "./parse.ts";
import { KV_PREFIX } from "./types.ts";
import type { FileMetadata, StorageBackend } from "./types.ts";

export interface CachePresetOption {
  id: "no-store" | "1h" | "1d" | "7d" | "30d" | "custom";
  value: string;
  headerPreview: string;
}

export const CACHE_PRESETS: readonly CachePresetOption[] = [
  { id: "no-store", value: "no-store", headerPreview: "no-store" },
  { id: "1h", value: "1h", headerPreview: "public, max-age=3600" },
  { id: "1d", value: "1d", headerPreview: "public, max-age=86400" },
  { id: "7d", value: "7d", headerPreview: "public, max-age=604800" },
  { id: "30d", value: "30d", headerPreview: "public, max-age=2592000" },
  { id: "custom", value: "custom", headerPreview: "" },
] as const;

export type ExpirationPresetId = "never" | "1h" | "24h" | "7d" | "custom";

export const EXPIRATION_PRESETS: readonly ExpirationPresetId[] = [
  "never",
  "1h",
  "24h",
  "7d",
  "custom",
] as const;

const WORKER_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const R2_BUCKET_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

export function isValidWorkerName(name: string): boolean {
  return WORKER_NAME_PATTERN.test(name.trim());
}

export function isValidR2BucketName(name: string): boolean {
  return R2_BUCKET_NAME_PATTERN.test(name.trim());
}

/**
 * Construct a shareable public URL from a Gateway Worker base URL and normalized slug.
 */
export function buildPublicUrl(baseUrl: string, slug: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanSlug = slug.replace(/^\/+/, "").replace(/\/+$/, "");
  const encodedPath = cleanSlug
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${cleanBase}/${encodedPath}`;
}

export interface PrepareUploadMetadataParams {
  fileName: string;
  size: number;
  contentType?: string;
  slug?: string;
  cache?: string;
  defaultCache: string;
  expires?: string;
  password?: string;
  track?: boolean;
  defaultTrack: boolean;
  customMeta?: Record<string, string>;
}

export interface PreparedUploadMetadata {
  slug: string;
  contentType: string;
  cacheControl: string;
  effectiveCacheControl: string;
  expiresAt?: string;
  passwordHash?: string;
  trackingEnabled: boolean;
  r2Key: string;
}

/**
 * Validate and normalize upload options + compute client-side PBKDF2 password hash
 * before making any Cloudflare API calls.
 */
export async function prepareUploadMetadata(
  params: PrepareUploadMetadataParams,
): Promise<PreparedUploadMetadata> {
  const slug = params.slug ? normalizeSlug(params.slug) : generateRandomSlug(8);
  const contentType = params.contentType || detectMimeType(params.fileName);
  const cacheControl = parseCacheControl(params.cache ?? params.defaultCache);
  const expiresAt = params.expires ? parseExpiration(params.expires) : undefined;
  const trackingEnabled = params.track ?? params.defaultTrack;
  const passwordHash = params.password ? await hashPassword(params.password) : undefined;
  const effectiveCacheControl = passwordHash ? "private, no-store" : cacheControl;
  const r2Key = `files/${slug}/${params.fileName}`;

  return {
    slug,
    contentType,
    cacheControl,
    effectiveCacheControl,
    ...(expiresAt ? { expiresAt } : {}),
    ...(passwordHash ? { passwordHash } : {}),
    trackingEnabled,
    r2Key,
  };
}

/**
 * Assemble the final `FileMetadata` object persisted to Workers KV under `meta:<slug>`.
 */
export function createFileMetadataRecord(
  prepared: PreparedUploadMetadata,
  details: {
    fileName: string;
    size: number;
    storageBackend: StorageBackend;
    customMeta?: Record<string, string>;
    createdAt?: string;
  },
): FileMetadata {
  const kvBlobKey =
    details.storageBackend === "kv" ? `${KV_PREFIX.BLOB}${prepared.slug}` : undefined;

  return {
    slug: prepared.slug,
    storage: details.storageBackend,
    r2Key: prepared.r2Key,
    ...(kvBlobKey ? { kvBlobKey } : {}),
    fileName: details.fileName,
    contentType: prepared.contentType,
    size: details.size,
    cacheControl: prepared.cacheControl,
    ...(prepared.expiresAt ? { expiresAt: prepared.expiresAt } : {}),
    ...(prepared.passwordHash ? { passwordHash: prepared.passwordHash } : {}),
    trackingEnabled: prepared.trackingEnabled,
    createdAt: details.createdAt ?? new Date().toISOString(),
    ...(details.customMeta ? { customMeta: details.customMeta } : {}),
  };
}

/**
 * Format byte sizes into human-readable strings (e.g. "2.4 MB").
 */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx++;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIdx]!}`;
}

/**
 * Generate a URL-safe, human-readable random passphrase for password-protected shares.
 */
export function generatePassphrase(length: number = 14): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

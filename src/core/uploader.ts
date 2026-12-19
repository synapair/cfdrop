/**
 * Core file upload, listing, stats, and deletion operations.
 *
 * Intentionally separated from Node filesystem I/O (`uploadFile` takes `Uint8Array`)
 * so that CLI, Electron/Tauri desktop apps, and Web UIs can share the exact same upload pipeline.
 */

import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { normalizeSlug } from "../shared/parse.ts";
import { KV_MAX_BLOB_BYTES, KV_PREFIX } from "../shared/types.ts";
import {
  buildPublicUrl,
  createFileMetadataRecord,
  prepareUploadMetadata,
} from "../shared/upload-helpers.ts";
import type {
  FileMetadata,
  ProgressCallback,
  ResolvedConfig,
  StorageBackend,
  StorageMode,
  TrackerSummary,
} from "../shared/types.ts";
import {
  CloudflareClient,
  getR2DashboardUrl,
  isR2NotEnabledError,
} from "./cloudflare-client.ts";
import { assertCredentials, resolveValidAuthConfig } from "./config.ts";
import { deployGateway, resolveWorkerBaseUrl } from "./deploy.ts";

export interface UploadFileInput {
  /** Raw file bytes (compatible with Node Buffer, Web File/ArrayBuffer, Electron IPC). */
  content: Uint8Array;
  /** Original filename (used for MIME detection and Content-Disposition). */
  fileName: string;
  /** Optional explicit MIME type override. */
  contentType?: string;
  /** Desired public slug (auto-generated random ID if omitted). */
  slug?: string;
  /** Cache preset, integer seconds, or raw Cache-Control header. */
  cache?: string;
  /** Expiration duration (`1h`, `24h`, `7d`) or ISO-8601 timestamp. */
  expires?: string;
  /** Optional plaintext password (hashed with PBKDF2-SHA256 before writing to KV). */
  password?: string;
  /** Enable lightweight access tracking for this file. */
  track?: boolean;
  /** Storage backend preference ("auto" uses R2 when enabled and seamlessly falls back to KV <= 25 MB). */
  storage?: StorageMode;
  /** Force deploying/updating the Gateway Worker before uploading. */
  forceDeploy?: boolean;
  /** Auto-deploy the Gateway Worker if it does not exist yet (default: true). */
  autoDeploy?: boolean;
  /** Optional custom metadata for GUI/Web UI extensions. */
  customMeta?: Record<string, string>;
  /** Optional progress callback. */
  onProgress?: ProgressCallback;
}

export interface UploadFileResult {
  /** Public shareable URL for the uploaded file. */
  publicUrl: string;
  /** Gateway Worker base URL. */
  workerBaseUrl: string;
  /** Stored metadata written to KV. */
  metadata: FileMetadata;
  /** Effective Cache-Control header served by the Gateway (forced to `private, no-store` if password-protected). */
  effectiveCacheControl: string;
  /** Whether the Gateway Worker was deployed/updated during this upload. */
  gatewayDeployed: boolean;
  /** Actual storage backend used ("r2" or "kv"). */
  storageBackend: StorageBackend;
  /** True if R2 was not enabled and upload automatically fell back to Workers KV. */
  r2FallbackUsed: boolean;
}

async function createClient(
  config: ResolvedConfig,
  client?: CloudflareClient,
): Promise<CloudflareClient> {
  const activeConfig = client ? config : await resolveValidAuthConfig(config);
  assertCredentials(activeConfig);
  return (
    client ??
    new CloudflareClient({
      accountId: activeConfig.accountId,
      apiToken: activeConfig.apiToken,
    })
  );
}

/**
 * Upload raw bytes to R2 and register metadata in Workers KV.
 * Auto-provisions resources & deploys the Gateway Worker if not yet present.
 */
export async function uploadFile(
  config: ResolvedConfig,
  input: UploadFileInput,
  clientOverride?: CloudflareClient,
): Promise<UploadFileResult> {
  const client = await createClient(config, clientOverride);
  const onProgress = input.onProgress;

  // Validate & prepare metadata fields upfront before making network calls
  const prepared = await prepareUploadMetadata({
    fileName: input.fileName,
    size: input.content.byteLength,
    contentType: input.contentType,
    slug: input.slug,
    cache: input.cache,
    defaultCache: config.defaultCache,
    expires: input.expires,
    password: input.password,
    track: input.track,
    defaultTrack: config.defaultTrack,
    customMeta: input.customMeta,
  });
  const { slug, contentType, effectiveCacheControl } = prepared;

  // Ensure Gateway Worker, KV namespace, and storage backend (R2 or KV fallback) are ready
  let kvNamespaceId: string;
  let r2BucketName = config.r2BucketName;
  let workerBaseUrl: string;
  let gatewayDeployed = false;
  let storageBackend: StorageBackend = "r2";
  let r2FallbackUsed = false;
  const requestedStorage: StorageMode = input.storage ?? config.storageMode ?? "auto";

  const autoDeploy = input.autoDeploy ?? true;
  const needsDeploy =
    Boolean(input.forceDeploy) || (autoDeploy && !(await client.workerExists(config.workerName)));

  if (needsDeploy) {
    const deployed = await deployGateway({
      config,
      client,
      storageMode: requestedStorage,
      onProgress,
    });
    kvNamespaceId = deployed.kvNamespaceId;
    r2BucketName = deployed.r2BucketName ?? config.r2BucketName;
    workerBaseUrl = deployed.workerBaseUrl;
    storageBackend = deployed.storageBackend;
    r2FallbackUsed = deployed.r2FallbackUsed;
    gatewayDeployed = true;
  } else {
    onProgress?.({
      step: "resolve-resources",
      message: `Resolving KV namespace and storage backend for "${config.workerName}"...`,
    });
    const kv = await client.ensureKvNamespace(
      config.kvNamespaceTitle,
      config.kvNamespaceId,
    );
    kvNamespaceId = kv.id;

    if (requestedStorage === "kv") {
      storageBackend = "kv";
    } else {
      try {
        const r2 = await client.ensureR2Bucket(config.r2BucketName);
        r2BucketName = r2.name;
        storageBackend = "r2";
      } catch (err) {
        if (requestedStorage === "auto" && isR2NotEnabledError(err)) {
          storageBackend = "kv";
          r2FallbackUsed = true;
        } else {
          throw err;
        }
      }
    }
    workerBaseUrl = await resolveWorkerBaseUrl(config, client);
  }

  // 1. Upload file body to R2 or Workers KV fallback
  const r2Key = prepared.r2Key;

  if (storageBackend === "kv") {
    if (input.content.byteLength > KV_MAX_BLOB_BYTES) {
      const sizeMb = (input.content.byteLength / (1024 * 1024)).toFixed(1);
      const r2Url = getR2DashboardUrl(config.accountId);
      throw new Error(
        `File "${input.fileName}" (${sizeMb} MB) exceeds the 25 MB Workers KV limit. ` +
          `Enable Cloudflare R2 once in your dashboard to host files up to 300 MB: ${r2Url}`,
      );
    }
    const kvBlobKey = `${KV_PREFIX.BLOB}${slug}`;
    onProgress?.({
      step: "upload-r2",
      message: `Uploading ${input.fileName} (${input.content.byteLength} bytes) to Workers KV...`,
    });
    await client.putKvBinary(kvNamespaceId, kvBlobKey, input.content);
  } else {
    onProgress?.({
      step: "upload-r2",
      message: `Uploading ${input.fileName} (${input.content.byteLength} bytes) to R2...`,
    });
    await client.putR2Object(r2BucketName, r2Key, input.content, contentType);
  }

  // 2. Write metadata to Workers KV
  const metadata = createFileMetadataRecord(prepared, {
    fileName: input.fileName,
    size: input.content.byteLength,
    storageBackend,
    customMeta: input.customMeta,
  });

  onProgress?.({
    step: "write-metadata",
    message: `Writing metadata to KV (${KV_PREFIX.META}${slug})...`,
  });
  await client.putKvValue(
    kvNamespaceId,
    `${KV_PREFIX.META}${slug}`,
    JSON.stringify(metadata),
  );

  const publicUrl = buildPublicUrl(workerBaseUrl, slug);

  onProgress?.({
    step: "complete",
    message: `Uploaded successfully: ${publicUrl}`,
  });

  return {
    publicUrl,
    workerBaseUrl,
    metadata,
    effectiveCacheControl,
    gatewayDeployed,
    storageBackend,
    r2FallbackUsed,
  };
}

/**
 * Node.js convenience wrapper: read a local file from disk and upload it via `uploadFile`.
 */
export async function uploadFileFromPath(
  config: ResolvedConfig,
  filePath: string,
  options: Omit<UploadFileInput, "content" | "fileName"> & { fileName?: string } = {},
  clientOverride?: CloudflareClient,
): Promise<UploadFileResult> {
  const bytes = await readFile(filePath);
  const fileName = options.fileName || basename(filePath);
  return uploadFile(
    config,
    {
      ...options,
      content: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      fileName,
    },
    clientOverride,
  );
}

/**
 * List uploaded files by reading `meta:*` entries from Workers KV.
 */
export async function listFiles(
  config: ResolvedConfig,
  clientOverride?: CloudflareClient,
): Promise<FileMetadata[]> {
  const client = await createClient(config, clientOverride);
  const kv = await client.ensureKvNamespace(config.kvNamespaceTitle, config.kvNamespaceId);
  const keys = await client.listKvKeys(kv.id, KV_PREFIX.META);

  const results = await Promise.all(
    keys.map(async (entry) => {
      const raw = await client.getKvValue(kv.id, entry.name);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as FileMetadata;
      } catch {
        return null;
      }
    }),
  );

  return results
    .filter((item): item is FileMetadata => item !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Fetch lightweight tracker summary for a given slug from Workers KV.
 */
export async function getFileStats(
  config: ResolvedConfig,
  slugInput: string,
  clientOverride?: CloudflareClient,
): Promise<TrackerSummary | null> {
  const client = await createClient(config, clientOverride);
  const slug = normalizeSlug(slugInput);
  const kv = await client.ensureKvNamespace(config.kvNamespaceTitle, config.kvNamespaceId);
  const raw = await client.getKvValue(kv.id, `${KV_PREFIX.TRACK_SUMMARY}${slug}`);
  if (!raw) {
    return null;
  }
  return JSON.parse(raw) as TrackerSummary;
}

/**
 * Delete a hosted file from R2 and remove its metadata & tracker summary from KV.
 */
export async function deleteFile(
  config: ResolvedConfig,
  slugInput: string,
  clientOverride?: CloudflareClient,
): Promise<{ deleted: boolean; slug: string }> {
  const client = await createClient(config, clientOverride);
  const slug = normalizeSlug(slugInput);
  const kv = await client.ensureKvNamespace(config.kvNamespaceTitle, config.kvNamespaceId);
  const metaKey = `${KV_PREFIX.META}${slug}`;
  const raw = await client.getKvValue(kv.id, metaKey);

  if (!raw) {
    return { deleted: false, slug };
  }

  const meta = JSON.parse(raw) as FileMetadata;
  if (meta.storage === "kv") {
    await client.deleteKvValue(kv.id, meta.kvBlobKey || `${KV_PREFIX.BLOB}${slug}`);
  } else {
    try {
      await client.deleteR2Object(config.r2BucketName, meta.r2Key);
    } catch (err) {
      if (!isR2NotEnabledError(err)) {
        throw err;
      }
    }
  }
  await client.deleteKvValue(kv.id, metaKey);
  await client.deleteKvValue(kv.id, `${KV_PREFIX.TRACK_SUMMARY}${slug}`);

  // Best-effort cleanup of individual tracker event keys for this slug
  try {
    const eventKeys = await client.listKvKeys(kv.id, `${KV_PREFIX.TRACK_EVENT}${slug}:`);
    await Promise.all(eventKeys.map((entry) => client.deleteKvValue(kv.id, entry.name)));
  } catch {
    // Non-fatal: event keys also carry automatic 30-day KV TTL
  }

  return { deleted: true, slug };
}

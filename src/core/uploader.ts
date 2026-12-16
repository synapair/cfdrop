/**
 * Core file upload, listing, stats, and deletion operations.
 *
 * Intentionally separated from Node filesystem I/O (`uploadFile` takes `Uint8Array`)
 * so that CLI, Electron/Tauri desktop apps, and Web UIs can share the exact same upload pipeline.
 */

import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { hashPassword } from "../shared/crypto.ts";
import { detectMimeType } from "../shared/mime.ts";
import {
  generateRandomSlug,
  normalizeSlug,
  parseCacheControl,
  parseExpiration,
} from "../shared/parse.ts";
import { KV_PREFIX } from "../shared/types.ts";
import type {
  FileMetadata,
  ProgressCallback,
  ResolvedConfig,
  TrackerSummary,
} from "../shared/types.ts";
import { CloudflareClient } from "./cloudflare-client.ts";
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
}

function buildPublicUrl(baseUrl: string, slug: string): string {
  const encodedPath = slug
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${baseUrl.replace(/\/+$/, "")}/${encodedPath}`;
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
  const slug = input.slug ? normalizeSlug(input.slug) : generateRandomSlug(8);
  const contentType = input.contentType || detectMimeType(input.fileName);
  const cacheControl = parseCacheControl(input.cache ?? config.defaultCache);
  const expiresAt = input.expires ? parseExpiration(input.expires) : undefined;
  const trackingEnabled = input.track ?? config.defaultTrack;
  const passwordHash = input.password ? await hashPassword(input.password) : undefined;

  // Ensure Gateway Worker, KV namespace, and R2 bucket are ready
  let kvNamespaceId: string;
  let r2BucketName = config.r2BucketName;
  let workerBaseUrl: string;
  let gatewayDeployed = false;

  const autoDeploy = input.autoDeploy ?? true;
  const needsDeploy =
    Boolean(input.forceDeploy) || (autoDeploy && !(await client.workerExists(config.workerName)));

  if (needsDeploy) {
    const deployed = await deployGateway({
      config,
      client,
      onProgress,
    });
    kvNamespaceId = deployed.kvNamespaceId;
    r2BucketName = deployed.r2BucketName;
    workerBaseUrl = deployed.workerBaseUrl;
    gatewayDeployed = true;
  } else {
    onProgress?.({
      step: "resolve-resources",
      message: `Resolving KV namespace and R2 bucket for "${config.workerName}"...`,
    });
    const kv = await client.ensureKvNamespace(
      config.kvNamespaceTitle,
      config.kvNamespaceId,
    );
    const r2 = await client.ensureR2Bucket(config.r2BucketName);
    kvNamespaceId = kv.id;
    r2BucketName = r2.name;
    workerBaseUrl = await resolveWorkerBaseUrl(config, client);
  }

  // 1. Upload file body to R2
  const r2Key = `files/${slug}/${input.fileName}`;
  onProgress?.({
    step: "upload-r2",
    message: `Uploading ${input.fileName} (${input.content.byteLength} bytes) to R2...`,
  });
  await client.putR2Object(r2BucketName, r2Key, input.content, contentType);

  // 2. Write metadata to Workers KV
  const metadata: FileMetadata = {
    slug,
    r2Key,
    fileName: input.fileName,
    contentType,
    size: input.content.byteLength,
    cacheControl,
    ...(expiresAt ? { expiresAt } : {}),
    ...(passwordHash ? { passwordHash } : {}),
    trackingEnabled,
    createdAt: new Date().toISOString(),
    ...(input.customMeta ? { customMeta: input.customMeta } : {}),
  };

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
  const effectiveCacheControl = passwordHash ? "private, no-store" : cacheControl;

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
  await client.deleteR2Object(config.r2BucketName, meta.r2Key);
  await client.deleteKvValue(kv.id, metaKey);
  await client.deleteKvValue(kv.id, `${KV_PREFIX.TRACK_SUMMARY}${slug}`);

  return { deleted: true, slug };
}

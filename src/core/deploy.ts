/**
 * Gateway Worker provisioning & deployment orchestrator.
 *
 * Ensures that the user's Cloudflare account has:
 *   1. Workers KV namespace (for metadata & tracker logs)
 *   2. Cloudflare R2 bucket (for static file storage)
 *   3. Deployed Gateway Worker script bound to the KV, R2, and AUTH_SECRET
 *   4. Enabled `*.workers.dev` subdomain route
 *
 * Safe to call repeatedly (idempotent): reuses existing KV/R2 resources and preserves
 * existing `AUTH_SECRET` on Worker updates unless `rotateAuthSecret: true` is passed.
 */

import { generateRandomSecret } from "../shared/crypto.ts";
import type {
  ProgressCallback,
  ResolvedConfig,
  StorageBackend,
  StorageMode,
} from "../shared/types.ts";
import { CloudflareClient, isR2NotEnabledError } from "./cloudflare-client.ts";
import { assertCredentials, resolveValidAuthConfig } from "./config.ts";
import { generateGatewayWorker } from "./worker-generator.ts";

export interface DeployGatewayOptions {
  config: ResolvedConfig;
  /** Optional custom CloudflareClient (for reuse or mocking in tests). */
  client?: CloudflareClient;
  /** Storage mode override ("auto" falls back to KV when R2 is not enabled). */
  storageMode?: StorageMode;
  /** Rotate the Worker's HMAC cookie signing secret (`AUTH_SECRET`). */
  rotateAuthSecret?: boolean;
  /** Optional explicit AUTH_SECRET (if omitted, generated automatically on first deploy). */
  authSecret?: string;
  /** Optional status code returned by the Gateway for expired links. */
  expiredStatusCode?: "404" | "410";
  /** Optional progress callback for CLI/GUI status updates. */
  onProgress?: ProgressCallback;
}

export interface DeployGatewayResult {
  workerName: string;
  workerBaseUrl: string;
  kvNamespaceId: string;
  kvNamespaceTitle: string;
  r2BucketName?: string;
  /** Effective storage backend bound to the deployed Worker ("r2" or "kv"). */
  storageBackend: StorageBackend;
  /** True when R2 was not enabled on the account and deployment automatically fell back to KV. */
  r2FallbackUsed: boolean;
  created: {
    kvNamespace: boolean;
    r2Bucket: boolean;
    worker: boolean;
  };
}

/**
 * Resolve the public base URL of a deployed Worker (customDomain if configured, otherwise workers.dev).
 */
export async function resolveWorkerBaseUrl(
  config: ResolvedConfig,
  client: CloudflareClient,
): Promise<string> {
  if (config.customDomain) {
    return config.customDomain.replace(/\/+$/, "");
  }
  const subdomain = await client.getWorkersSubdomain();
  return `https://${config.workerName}.${subdomain}.workers.dev`;
}

/**
 * Provision KV & R2 (if needed) and deploy/update the cfdrop Gateway Worker.
 */
export async function deployGateway(
  options: DeployGatewayOptions,
): Promise<DeployGatewayResult> {
  const { onProgress } = options;
  const config = options.client ? options.config : await resolveValidAuthConfig(options.config);
  assertCredentials(config);

  const client =
    options.client ??
    new CloudflareClient({
      accountId: config.accountId,
      apiToken: config.apiToken,
    });

  // 1. Ensure Workers KV namespace
  onProgress?.({
    step: "provision-kv",
    message: `Checking KV namespace "${config.kvNamespaceTitle}"...`,
  });
  const kv = await client.ensureKvNamespace(
    config.kvNamespaceTitle,
    config.kvNamespaceId,
  );

  // 2. Ensure R2 bucket (with seamless auto-fallback to KV when R2 is not yet enabled on account)
  const storageMode: StorageMode = options.storageMode ?? config.storageMode ?? "auto";
  let r2: { name?: string; created: boolean } = { created: false };
  let storageBackend: StorageBackend = "r2";
  let r2FallbackUsed = false;

  if (storageMode === "kv") {
    storageBackend = "kv";
  } else {
    onProgress?.({
      step: "provision-r2",
      message: `Checking R2 bucket "${config.r2BucketName}"...`,
    });
    try {
      r2 = await client.ensureR2Bucket(config.r2BucketName);
      storageBackend = "r2";
    } catch (err) {
      if (storageMode === "auto" && isR2NotEnabledError(err)) {
        storageBackend = "kv";
        r2FallbackUsed = true;
        onProgress?.({
          step: "provision-r2",
          message: `R2 is not enabled on this account — automatically using Workers KV storage (<= 25 MB).`,
        });
      } else {
        throw err;
      }
    }
  }

  // 3. Detect whether this is a first deploy or update (controls AUTH_SECRET lifecycle)
  const workerAlreadyExists = await client.workerExists(config.workerName);
  const shouldSetNewSecret =
    Boolean(options.authSecret) || Boolean(options.rotateAuthSecret) || !workerAlreadyExists;
  const authSecret = shouldSetNewSecret
    ? (options.authSecret ?? generateRandomSecret(32))
    : undefined;

  // 4. Generate Gateway Worker bundle & metadata
  onProgress?.({
    step: "generate-worker",
    message: `Generating Gateway Worker module for "${config.workerName}"...`,
  });
  const bundle = await generateGatewayWorker({
    kvNamespaceId: kv.id,
    ...(storageBackend === "r2" && r2.name ? { r2BucketName: r2.name } : {}),
    authSecret,
    preserveExistingSecrets: workerAlreadyExists && !shouldSetNewSecret,
    siteTitle: config.siteTitle,
    defaultLanguage: config.language,
    expiredStatusCode: options.expiredStatusCode ?? "404",
    compatibilityDate: config.compatibilityDate,
  });

  // 5. Upload Worker script via Cloudflare REST API
  onProgress?.({
    step: "deploy-worker",
    message: `${workerAlreadyExists ? "Updating" : "Deploying"} Worker "${config.workerName}"...`,
  });
  await client.deployWorkerModule(config.workerName, bundle.jsModule, bundle.metadata);

  // 6. Enable workers.dev subdomain route (when not exclusively using customDomain)
  onProgress?.({
    step: "enable-subdomain",
    message: `Enabling workers.dev route for "${config.workerName}"...`,
  });
  await client.enableWorkersDevSubdomain(config.workerName);

  const workerBaseUrl = await resolveWorkerBaseUrl(config, client);

  onProgress?.({
    step: "complete",
    message: `Gateway Worker is live at ${workerBaseUrl}`,
  });

  return {
    workerName: config.workerName,
    workerBaseUrl,
    kvNamespaceId: kv.id,
    kvNamespaceTitle: kv.title,
    ...(r2.name ? { r2BucketName: r2.name } : {}),
    storageBackend,
    r2FallbackUsed,
    created: {
      kvNamespace: kv.created,
      r2Bucket: r2.created,
      worker: !workerAlreadyExists,
    },
  };
}

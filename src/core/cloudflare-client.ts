/**
 * Minimal, zero-dependency Cloudflare REST API v4 client.
 *
 * Uses only standard Web Fetch API (`fetch`, `FormData`, `Blob`), making it portable
 * across Node.js, Bun, Electron, Tauri, and browser-based BYOA UIs (when proxied or CORS-enabled).
 *
 * Note on R2 uploads:
 * Uses Cloudflare REST API `PUT /accounts/:id/r2/buckets/:bucket/objects/:key`
 * so users only need a single Cloudflare API Token (no separate S3 Access Keys needed for MVP).
 * Limit: 300 MB per object via REST API. For larger files, extend with an S3 SigV4 adapter.
 */

export interface CloudflareClientOptions {
  accountId: string;
  apiToken: string;
  /** Override base URL for testing or custom gateways. */
  apiBaseUrl?: string;
  /** Injectable fetch implementation for unit/integration testing. */
  fetchImpl?: typeof fetch;
}

export interface CloudflareApiErrorItem {
  code: number;
  message: string;
}

export class CloudflareApiError extends Error {
  readonly status: number;
  readonly errors: CloudflareApiErrorItem[];
  readonly endpoint: string;

  constructor(
    message: string,
    status: number,
    endpoint: string,
    errors: CloudflareApiErrorItem[] = [],
  ) {
    super(message);
    this.name = "CloudflareApiError";
    this.status = status;
    this.endpoint = endpoint;
    this.errors = errors;
  }
}

interface CfEnvelope<T> {
  success: boolean;
  result: T;
  result_info?: {
    cursor?: string;
    count?: number;
  };
  errors?: CloudflareApiErrorItem[];
  messages?: CloudflareApiErrorItem[];
}

export interface KvNamespaceInfo {
  id: string;
  title: string;
}

export interface KvKeyEntry {
  name: string;
  expiration?: number;
  metadata?: Record<string, unknown>;
}

export interface CloudflareAccountInfo {
  id: string;
  name: string;
}

export interface R2BucketInfo {
  name: string;
  creation_date?: string;
}

export interface WorkerScriptInfo {
  id: string;
  etag?: string;
  created_on?: string;
  modified_on?: string;
}

export function isR2NotEnabledError(error: unknown): boolean {
  if (!(error instanceof CloudflareApiError)) return false;
  if (error.errors.some((e) => e.code === 10042)) return true;
  return /enable\s+R2/i.test(error.message);
}

export function getR2DashboardUrl(accountId: string): string {
  return `https://dash.cloudflare.com/${encodeURIComponent(accountId)}/r2/overview`;
}

export interface ConnectionCheckResult {
  /** True when core delivery (Workers + KV) is ready. R2 is optional when KV fallback is available. */
  ok: boolean;
  workers: { ok: boolean; subdomain?: string; error?: string };
  kv: { ok: boolean; count?: number; error?: string };
  r2: { ok: boolean; notEnabled?: boolean; dashboardUrl?: string; count?: number; error?: string };
}

export type WorkerBinding =
  | { type: "kv_namespace"; name: string; namespace_id: string }
  | { type: "r2_bucket"; name: string; bucket_name: string }
  | { type: "plain_text"; name: string; text: string }
  | { type: "secret_text"; name: string; text: string };

export interface WorkerDeployMetadata {
  main_module: string;
  compatibility_date: string;
  bindings: WorkerBinding[];
  /** Preserves existing secret bindings when updating script without rotating secrets. */
  keep_bindings?: string[];
}

export class CloudflareClient {
  readonly accountId: string;
  private readonly apiToken: string;
  private readonly apiBaseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: CloudflareClientOptions) {
    if (!options.accountId) {
      throw new Error("Cloudflare accountId is required.");
    }
    if (!options.apiToken) {
      throw new Error("Cloudflare apiToken is required.");
    }
    this.accountId = options.accountId;
    this.apiToken = options.apiToken;
    this.apiBaseUrl = (options.apiBaseUrl ?? "https://api.cloudflare.com/client/v4").replace(
      /\/+$/,
      "",
    );
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  /**
   * List Cloudflare accounts accessible to an OAuth access token or API token
   * without needing an Account ID beforehand (used right after `cfdrop login`).
   */
  static async listAccountsWithToken(
    accessToken: string,
    options: { apiBaseUrl?: string; fetchImpl?: typeof fetch } = {},
  ): Promise<CloudflareAccountInfo[]> {
    const base = (options.apiBaseUrl ?? "https://api.cloudflare.com/client/v4").replace(/\/+$/, "");
    const fetchImpl: typeof fetch =
      options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    const path = "/accounts?per_page=50";
    const response = await fetchImpl(`${base}${path}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    });
    const text = await response.text();
    let parsed: CfEnvelope<CloudflareAccountInfo[]> | null = null;
    try {
      parsed = JSON.parse(text) as CfEnvelope<CloudflareAccountInfo[]>;
    } catch {
      parsed = null;
    }
    if (!response.ok || !parsed || parsed.success === false) {
      const errors = parsed?.errors ?? [];
      const detail =
        errors.length > 0
          ? errors
              .map((e) => (e.code !== undefined ? `[${e.code}] ${e.message}` : e.message))
              .join("; ")
          : text || response.statusText;
      throw new CloudflareApiError(
        `Failed to list Cloudflare accounts (${response.status}): ${detail}`,
        response.status,
        path,
        errors,
      );
    }
    return parsed.result ?? [];
  }

  private url(path: string): string {
    return `${this.apiBaseUrl}${path}`;
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.apiToken}`,
      ...extra,
    };
  }

  private async requestJson<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const endpoint = this.url(path);
    const headers = this.authHeaders(
      body !== undefined ? { "Content-Type": "application/json" } : undefined,
    );

    const response = await this.fetchImpl(endpoint, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await response.text();
    let parsed: CfEnvelope<T> | null = null;
    try {
      parsed = JSON.parse(text) as CfEnvelope<T>;
    } catch {
      parsed = null;
    }

    if (!response.ok || (parsed && parsed.success === false)) {
      const errors = parsed?.errors ?? [];
      const detail =
        errors.length > 0
          ? errors
              .map((e) => (e.code !== undefined ? `[${e.code}] ${e.message}` : e.message))
              .join("; ")
          : text || response.statusText;
      throw new CloudflareApiError(
        `Cloudflare API ${method} ${path} failed (${response.status}): ${detail}`,
        response.status,
        path,
        errors,
      );
    }

    if (!parsed) {
      throw new CloudflareApiError(
        `Unexpected non-JSON response from Cloudflare API ${method} ${path}`,
        response.status,
        path,
      );
    }

    return parsed.result;
  }

  // -------------------------------------------------------------------------
  // Connection & Permission Diagnostics (for interactive setup & GUI settings)
  // -------------------------------------------------------------------------

  /**
   * Verify API token & account permissions across Workers, KV, and R2 in parallel.
   */
  async verifyConnection(): Promise<ConnectionCheckResult> {
    const [workersRes, kvRes, r2Res] = await Promise.allSettled([
      this.getWorkersSubdomain(),
      this.listKvNamespaces(),
      this.listR2Buckets(),
    ]);

    const workers =
      workersRes.status === "fulfilled"
        ? { ok: true, subdomain: workersRes.value }
        : {
            ok: false,
            error:
              workersRes.reason instanceof Error
                ? workersRes.reason.message
                : String(workersRes.reason),
          };

    const kv =
      kvRes.status === "fulfilled"
        ? { ok: true, count: kvRes.value.length }
        : {
            ok: false,
            error: kvRes.reason instanceof Error ? kvRes.reason.message : String(kvRes.reason),
          };

    const r2 =
      r2Res.status === "fulfilled"
        ? { ok: true, count: r2Res.value.length }
        : isR2NotEnabledError(r2Res.reason)
          ? {
              ok: false,
              notEnabled: true,
              dashboardUrl: getR2DashboardUrl(this.accountId),
              error:
                r2Res.reason instanceof Error
                  ? r2Res.reason.message
                  : String(r2Res.reason),
            }
          : {
              ok: false,
              error: r2Res.reason instanceof Error ? r2Res.reason.message : String(r2Res.reason),
            };

    return {
      // Workers + KV are sufficient because cfdrop seamlessly falls back to KV (<= 25 MB) when R2 is not enabled.
      ok: workers.ok && kv.ok && (r2.ok || Boolean(r2.notEnabled)),
      workers,
      kv,
      r2,
    };
  }

  // -------------------------------------------------------------------------
  // Workers Script & Subdomain Operations
  // -------------------------------------------------------------------------

  async getWorkersSubdomain(): Promise<string> {
    const result = await this.requestJson<{ subdomain: string }>(
      "GET",
      `/accounts/${this.accountId}/workers/subdomain`,
    );
    if (!result?.subdomain) {
      throw new Error(
        "Could not resolve Cloudflare workers.dev subdomain. Ensure your account has a workers.dev subdomain enabled.",
      );
    }
    return result.subdomain;
  }

  /**
   * List Worker scripts deployed in the user's Cloudflare account.
   */
  async listWorkerScripts(): Promise<WorkerScriptInfo[]> {
    const result = await this.requestJson<WorkerScriptInfo[]>(
      "GET",
      `/accounts/${this.accountId}/workers/scripts`,
    );
    return Array.isArray(result) ? result : [];
  }

  /**
   * Check whether a Worker script already exists in the user's account.
   */
  async workerExists(scriptName: string): Promise<boolean> {
    const path = `/accounts/${this.accountId}/workers/scripts/${encodeURIComponent(scriptName)}`;
    const response = await this.fetchImpl(this.url(path), {
      method: "GET",
      headers: this.authHeaders(),
    });
    if (response.status === 404) {
      return false;
    }
    if (!response.ok) {
      const text = await response.text();
      throw new CloudflareApiError(
        `Failed to inspect Worker "${scriptName}" (${response.status}): ${text}`,
        response.status,
        path,
      );
    }
    return true;
  }

  /**
   * Upload/update an ES Module Cloudflare Worker with KV/R2/secret bindings.
   */
  async deployWorkerModule(
    scriptName: string,
    moduleCode: string,
    metadata: WorkerDeployMetadata,
  ): Promise<{ id?: string; etag?: string }> {
    const path = `/accounts/${this.accountId}/workers/scripts/${encodeURIComponent(scriptName)}`;
    const form = new FormData();

    form.append(
      "metadata",
      new Blob([JSON.stringify(metadata)], { type: "application/json" }),
    );
    form.append(
      metadata.main_module,
      new Blob([moduleCode], { type: "application/javascript+module" }),
      metadata.main_module,
    );

    const response = await this.fetchImpl(this.url(path), {
      method: "PUT",
      headers: this.authHeaders(),
      body: form,
    });

    const text = await response.text();
    let parsed: CfEnvelope<{ id?: string; etag?: string }> | null = null;
    try {
      parsed = JSON.parse(text) as CfEnvelope<{ id?: string; etag?: string }>;
    } catch {
      parsed = null;
    }

    if (!response.ok || (parsed && parsed.success === false)) {
      const errors = parsed?.errors ?? [];
      const detail =
        errors.length > 0
          ? errors
              .map((e) => (e.code !== undefined ? `[${e.code}] ${e.message}` : e.message))
              .join("; ")
          : text || response.statusText;
      throw new CloudflareApiError(
        `Failed to deploy Worker "${scriptName}" (${response.status}): ${detail}`,
        response.status,
        path,
        errors,
      );
    }

    return parsed?.result ?? {};
  }

  /**
   * Enable the `*.workers.dev` route for a deployed Worker script.
   */
  async enableWorkersDevSubdomain(scriptName: string): Promise<void> {
    await this.requestJson<unknown>(
      "POST",
      `/accounts/${this.accountId}/workers/scripts/${encodeURIComponent(scriptName)}/subdomain`,
      { enabled: true },
    );
  }

  // -------------------------------------------------------------------------
  // Workers KV Operations
  // -------------------------------------------------------------------------

  async listKvNamespaces(): Promise<KvNamespaceInfo[]> {
    return this.requestJson<KvNamespaceInfo[]>(
      "GET",
      `/accounts/${this.accountId}/storage/kv/namespaces?per_page=100`,
    );
  }

  async createKvNamespace(title: string): Promise<KvNamespaceInfo> {
    return this.requestJson<KvNamespaceInfo>(
      "POST",
      `/accounts/${this.accountId}/storage/kv/namespaces`,
      { title },
    );
  }

  async ensureKvNamespace(
    title: string,
    explicitNamespaceId?: string,
  ): Promise<{ id: string; title: string; created: boolean }> {
    if (explicitNamespaceId) {
      return { id: explicitNamespaceId, title, created: false };
    }
    const namespaces = await this.listKvNamespaces();
    const existing = namespaces.find((ns) => ns.title === title);
    if (existing) {
      return { id: existing.id, title: existing.title, created: false };
    }
    const created = await this.createKvNamespace(title);
    return { id: created.id, title: created.title, created: true };
  }

  async putKvValue(
    namespaceId: string,
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ): Promise<void> {
    const query = options?.expirationTtl
      ? `?expiration_ttl=${Math.max(60, Math.floor(options.expirationTtl))}`
      : "";
    const path = `/accounts/${this.accountId}/storage/kv/namespaces/${encodeURIComponent(
      namespaceId,
    )}/values/${encodeURIComponent(key)}${query}`;

    const response = await this.fetchImpl(this.url(path), {
      method: "PUT",
      headers: this.authHeaders({ "Content-Type": "text/plain; charset=utf-8" }),
      body: value,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new CloudflareApiError(
        `Failed to write KV key "${key}" (${response.status}): ${text}`,
        response.status,
        path,
      );
    }
  }

  async putKvBinary(
    namespaceId: string,
    key: string,
    content: Uint8Array,
    options?: { expirationTtl?: number },
  ): Promise<void> {
    const query = options?.expirationTtl
      ? `?expiration_ttl=${Math.max(60, Math.floor(options.expirationTtl))}`
      : "";
    const path = `/accounts/${this.accountId}/storage/kv/namespaces/${encodeURIComponent(
      namespaceId,
    )}/values/${encodeURIComponent(key)}${query}`;

    const response = await this.fetchImpl(this.url(path), {
      method: "PUT",
      headers: this.authHeaders({ "Content-Type": "application/octet-stream" }),
      body: content as unknown as BodyInit,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new CloudflareApiError(
        `Failed to write binary KV key "${key}" (${response.status}): ${text}`,
        response.status,
        path,
      );
    }
  }

  async getKvValue(namespaceId: string, key: string): Promise<string | null> {
    const path = `/accounts/${this.accountId}/storage/kv/namespaces/${encodeURIComponent(
      namespaceId,
    )}/values/${encodeURIComponent(key)}`;

    const response = await this.fetchImpl(this.url(path), {
      method: "GET",
      headers: this.authHeaders(),
    });

    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      const text = await response.text();
      throw new CloudflareApiError(
        `Failed to read KV key "${key}" (${response.status}): ${text}`,
        response.status,
        path,
      );
    }
    return response.text();
  }

  async deleteKvValue(namespaceId: string, key: string): Promise<void> {
    const path = `/accounts/${this.accountId}/storage/kv/namespaces/${encodeURIComponent(
      namespaceId,
    )}/values/${encodeURIComponent(key)}`;

    const response = await this.fetchImpl(this.url(path), {
      method: "DELETE",
      headers: this.authHeaders(),
    });

    if (!response.ok && response.status !== 404) {
      const text = await response.text();
      throw new CloudflareApiError(
        `Failed to delete KV key "${key}" (${response.status}): ${text}`,
        response.status,
        path,
      );
    }
  }

  async listKvKeys(namespaceId: string, prefix?: string): Promise<KvKeyEntry[]> {
    const allKeys: KvKeyEntry[] = [];
    let cursor = "";
    for (let page = 0; page < 10; page++) {
      const params = new URLSearchParams();
      if (prefix) params.set("prefix", prefix);
      if (cursor) params.set("cursor", cursor);
      const qs = params.toString();
      const path = `/accounts/${this.accountId}/storage/kv/namespaces/${encodeURIComponent(
        namespaceId,
      )}/keys${qs ? `?${qs}` : ""}`;

      const response = await this.fetchImpl(this.url(path), {
        method: "GET",
        headers: this.authHeaders(),
      });
      const text = await response.text();
      let parsed: CfEnvelope<KvKeyEntry[]> | null = null;
      try {
        parsed = JSON.parse(text) as CfEnvelope<KvKeyEntry[]>;
      } catch {
        parsed = null;
      }
      if (!response.ok || !parsed || parsed.success === false) {
        const errors = parsed?.errors ?? [];
        const detail =
          errors.length > 0
            ? errors.map((e) => (e.code !== undefined ? `[${e.code}] ${e.message}` : e.message)).join("; ")
            : text || response.statusText;
        throw new CloudflareApiError(
          `Cloudflare API GET ${path} failed (${response.status}): ${detail}`,
          response.status,
          path,
          errors,
        );
      }
      if (Array.isArray(parsed.result)) {
        allKeys.push(...parsed.result);
      }
      const nextCursor = parsed.result_info?.cursor?.trim() ?? "";
      if (!nextCursor || nextCursor === cursor) {
        break;
      }
      cursor = nextCursor;
    }
    return allKeys;
  }

  // -------------------------------------------------------------------------
  // Cloudflare R2 Operations
  // -------------------------------------------------------------------------

  async listR2Buckets(): Promise<R2BucketInfo[]> {
    const result = await this.requestJson<{ buckets?: R2BucketInfo[] } | R2BucketInfo[]>(
      "GET",
      `/accounts/${this.accountId}/r2/buckets`,
    );
    if (Array.isArray(result)) {
      return result;
    }
    return result?.buckets ?? [];
  }

  async createR2Bucket(name: string): Promise<R2BucketInfo> {
    return this.requestJson<R2BucketInfo>(
      "POST",
      `/accounts/${this.accountId}/r2/buckets`,
      { name },
    );
  }

  async ensureR2Bucket(name: string): Promise<{ name: string; created: boolean }> {
    const buckets = await this.listR2Buckets();
    if (buckets.some((b) => b.name === name)) {
      return { name, created: false };
    }
    await this.createR2Bucket(name);
    return { name, created: true };
  }

  /**
   * Upload a binary object to R2 via Cloudflare REST API (up to 300 MB per object).
   */
  async putR2Object(
    bucketName: string,
    objectKey: string,
    content: Uint8Array,
    contentType: string,
  ): Promise<void> {
    const encodedKey = objectKey
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    const path = `/accounts/${this.accountId}/r2/buckets/${encodeURIComponent(
      bucketName,
    )}/objects/${encodedKey}`;

    const response = await this.fetchImpl(this.url(path), {
      method: "PUT",
      headers: this.authHeaders({
        "Content-Type": contentType || "application/octet-stream",
      }),
      body: content as unknown as BodyInit,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new CloudflareApiError(
        `Failed to upload R2 object "${objectKey}" (${response.status}): ${text}`,
        response.status,
        path,
      );
    }
  }

  async deleteR2Object(bucketName: string, objectKey: string): Promise<void> {
    const encodedKey = objectKey
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    const path = `/accounts/${this.accountId}/r2/buckets/${encodeURIComponent(
      bucketName,
    )}/objects/${encodedKey}`;

    const response = await this.fetchImpl(this.url(path), {
      method: "DELETE",
      headers: this.authHeaders(),
    });

    if (!response.ok && response.status !== 404) {
      const text = await response.text();
      throw new CloudflareApiError(
        `Failed to delete R2 object "${objectKey}" (${response.status}): ${text}`,
        response.status,
        path,
      );
    }
  }
}

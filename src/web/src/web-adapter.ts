import {
  DEFAULTS,
  createHttpAdapter,
  detectPreferredLocale,
  normalizeLocale,
} from "../../shared/index.ts";
import type {
  AppUploadRequest,
  AppUploadResponse,
  CfDropAdapter,
  ConnectionDiagnostics,
  DeployWorkerResponse,
  DeviceFlowStartResult,
  DeviceFlowStatusResult,
  HostedFilesResult,
  OAuthLoginResult,
  ProgressEvent,
  RuntimeInfo,
  SafeAccountInfo,
  SafeConfigSnapshot,
  SettingsUpdateInput,
  StorageMode,
  TrackerSummary,
  UploadHistoryEntry,
  WorkerDiscoveryResult,
} from "../../shared/index.ts";

const HOSTED_CONFIG_KEY = "cfdrop.hosted.config.v1";
const HOSTED_HISTORY_KEY = "cfdrop.hosted.history.v1";
const MAX_HOSTED_HISTORY = 200;
const REFRESH_BUFFER_MS = 60_000;

interface HostedStoredConfig {
  accountId: string;
  apiToken: string;
  oauthAccessToken?: string;
  oauthRefreshToken?: string;
  oauthExpiresAt?: string;
  oauthUserEmail?: string;
  oauthClientId?: string;
  workerName: string;
  r2BucketName: string;
  kvNamespaceTitle: string;
  storageMode: StorageMode;
  defaultCache: string;
  defaultTrack: boolean;
  customDomain: string;
  siteTitle: string;
  language: string;
}

function defaultHostedConfig(): HostedStoredConfig {
  const navLangs =
    typeof navigator !== "undefined"
      ? [...(navigator.languages ?? []), navigator.language].filter(Boolean)
      : [];
  return {
    accountId: "",
    apiToken: "",
    workerName: DEFAULTS.WORKER_NAME,
    r2BucketName: DEFAULTS.R2_BUCKET_NAME,
    kvNamespaceTitle: DEFAULTS.KV_NAMESPACE_TITLE,
    storageMode: "auto",
    defaultCache: "1h",
    defaultTrack: false,
    customDomain: "",
    siteTitle: DEFAULTS.SITE_TITLE,
    language: detectPreferredLocale(navLangs, "en"),
  };
}

function readHostedConfig(): HostedStoredConfig {
  const base = defaultHostedConfig();
  try {
    const raw = window.localStorage.getItem(HOSTED_CONFIG_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<HostedStoredConfig>;
    return {
      ...base,
      ...parsed,
      storageMode:
        parsed.storageMode === "r2" || parsed.storageMode === "kv"
          ? parsed.storageMode
          : "auto",
      language: normalizeLocale(parsed.language, normalizeLocale(base.language)),
    };
  } catch {
    return base;
  }
}

function writeHostedConfig(cfg: HostedStoredConfig): void {
  try {
    window.localStorage.setItem(HOSTED_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

function maskToken(token: string): string | undefined {
  if (!token) return undefined;
  if (token.length <= 8) return "••••••••";
  return `${token.slice(0, 4)}••••${token.slice(-4)}`;
}

function activeTokenOf(cfg: HostedStoredConfig): string {
  return cfg.apiToken.trim() || cfg.oauthAccessToken?.trim() || "";
}

function toSafeSnapshot(cfg: HostedStoredConfig): SafeConfigSnapshot {
  const hasApiToken = Boolean(cfg.apiToken.trim());
  const hasOAuth = Boolean(!hasApiToken && cfg.oauthAccessToken?.trim());
  const authMode = hasApiToken ? "api-token" : hasOAuth ? "oauth" : "none";
  const hasCredentials = Boolean(cfg.accountId.trim() && (hasApiToken || hasOAuth));
  return {
    accountId: cfg.accountId,
    authMode,
    hasCredentials,
    ...(hasOAuth && cfg.oauthUserEmail ? { userEmail: cfg.oauthUserEmail } : {}),
    ...(hasOAuth && cfg.oauthExpiresAt ? { tokenExpiresAt: cfg.oauthExpiresAt } : {}),
    maskedToken: maskToken(activeTokenOf(cfg)),
    workerName: cfg.workerName || DEFAULTS.WORKER_NAME,
    r2BucketName: cfg.r2BucketName || DEFAULTS.R2_BUCKET_NAME,
    storageMode: cfg.storageMode,
    kvNamespaceTitle: cfg.kvNamespaceTitle || DEFAULTS.KV_NAMESPACE_TITLE,
    defaultCache: cfg.defaultCache || "1h",
    defaultTrack: cfg.defaultTrack,
    ...(cfg.customDomain ? { customDomain: cfg.customDomain } : {}),
    siteTitle: cfg.siteTitle || DEFAULTS.SITE_TITLE,
    language: normalizeLocale(cfg.language),
    oauthClientId: cfg.oauthClientId ?? "",
    oauthRedirectUri: "",
    loadedSources: ["browser:localStorage"],
  };
}

function readHostedHistory(): UploadHistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(HOSTED_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as UploadHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

function writeHostedHistory(items: UploadHistoryEntry[]): void {
  try {
    window.localStorage.setItem(
      HOSTED_HISTORY_KEY,
      JSON.stringify(items.slice(0, MAX_HOSTED_HISTORY)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

function buildHostedHeaders(cfg: HostedStoredConfig = readHostedConfig()): Record<string, string> {
  const token = activeTokenOf(cfg);
  const payload = {
    workerName: cfg.workerName,
    r2BucketName: cfg.r2BucketName,
    kvNamespaceTitle: cfg.kvNamespaceTitle,
    storageMode: cfg.storageMode,
    defaultCache: cfg.defaultCache,
    defaultTrack: cfg.defaultTrack,
    customDomain: cfg.customDomain,
    siteTitle: cfg.siteTitle,
    language: cfg.language,
  };
  return {
    ...(cfg.accountId ? { "X-cfdrop-Account-Id": cfg.accountId } : {}),
    ...(token ? { "X-cfdrop-Api-Token": token } : {}),
    "X-cfdrop-Config": encodeURIComponent(JSON.stringify(payload)),
  };
}

export function createWebAdapter(apiBase: string = "/api"): CfDropAdapter {
  const normalizedBase = apiBase.replace(/\/+$/, "");
  let runtimePromise: Promise<RuntimeInfo> | null = null;
  let isHostedMode = false;
  let activeHostedClientId = "";

  const baseAdapter = createHttpAdapter({
    apiBase: normalizedBase,
    getHeaders: () => (isHostedMode ? buildHostedHeaders() : {}),

    async loginWithBrowserPkce(client, options) {
      const started = await client.apiJson<{ sessionId: string; authorizeUrl: string }>(
        "/auth/oauth/pkce/start",
        {
          method: "POST",
          body: JSON.stringify(options ?? {}),
        },
      );
      window.open(started.authorizeUrl, "_blank", "noopener,noreferrer");
      return client.apiJson<OAuthLoginResult>(
        `/auth/oauth/pkce/wait/${encodeURIComponent(started.sessionId)}`,
        { method: "GET" },
      );
    },

    async copyText(_client, text) {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    },

    async openExternalUrl(_client, url) {
      window.open(url, "_blank", "noopener,noreferrer");
    },
  });

  const ensureRuntime = async (): Promise<RuntimeInfo> => {
    if (!runtimePromise) {
      runtimePromise = baseAdapter.getRuntimeInfo().then((info) => {
        isHostedMode = Boolean(info.hosted);
        return info;
      });
    }
    return runtimePromise;
  };

  /** Silently refresh an expiring OAuth access token in hosted mode before Cloudflare API calls. */
  const ensureFreshHostedAuth = async (): Promise<void> => {
    const rt = await ensureRuntime();
    if (!rt.hosted) return;
    const cfg = readHostedConfig();
    if (cfg.apiToken.trim() || !cfg.oauthRefreshToken || !cfg.oauthExpiresAt) return;
    const expMs = Date.parse(cfg.oauthExpiresAt);
    if (!Number.isFinite(expMs) || expMs - Date.now() > REFRESH_BUFFER_MS) return;

    const res = await fetch(`${normalizedBase}/auth/oauth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        refreshToken: cfg.oauthRefreshToken,
        clientId: cfg.oauthClientId || undefined,
      }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      accessToken?: string;
      refreshToken?: string;
      expiresAt?: string;
    };
    if (data.accessToken) {
      writeHostedConfig({
        ...cfg,
        oauthAccessToken: data.accessToken,
        oauthRefreshToken: data.refreshToken || cfg.oauthRefreshToken,
        oauthExpiresAt: data.expiresAt || cfg.oauthExpiresAt,
      });
    }
  };

  return {
    ...baseAdapter,

    getRuntimeInfo: () => ensureRuntime(),

    async getConfig(): Promise<SafeConfigSnapshot> {
      const rt = await ensureRuntime();
      if (!rt.hosted) return baseAdapter.getConfig();
      return toSafeSnapshot(readHostedConfig());
    },

    async updateSettings(patch: SettingsUpdateInput): Promise<SafeConfigSnapshot> {
      const rt = await ensureRuntime();
      if (!rt.hosted) return baseAdapter.updateSettings(patch);
      const cur = readHostedConfig();
      const next: HostedStoredConfig = {
        ...cur,
        ...(patch.accountId !== undefined ? { accountId: patch.accountId.trim() } : {}),
        ...(patch.clearApiToken
          ? { apiToken: "" }
          : patch.apiToken !== undefined && patch.apiToken.trim() !== ""
            ? { apiToken: patch.apiToken.trim() }
            : {}),
        ...(patch.workerName !== undefined && patch.workerName.trim() !== ""
          ? { workerName: patch.workerName.trim() }
          : {}),
        ...(patch.r2BucketName !== undefined && patch.r2BucketName.trim() !== ""
          ? { r2BucketName: patch.r2BucketName.trim() }
          : {}),
        ...(patch.kvNamespaceTitle !== undefined && patch.kvNamespaceTitle.trim() !== ""
          ? { kvNamespaceTitle: patch.kvNamespaceTitle.trim() }
          : {}),
        ...(patch.storageMode !== undefined ? { storageMode: patch.storageMode } : {}),
        ...(patch.defaultCache !== undefined && patch.defaultCache.trim() !== ""
          ? { defaultCache: patch.defaultCache.trim() }
          : {}),
        ...(patch.defaultTrack !== undefined ? { defaultTrack: patch.defaultTrack } : {}),
        ...(patch.customDomain !== undefined ? { customDomain: patch.customDomain.trim() } : {}),
        ...(patch.siteTitle !== undefined && patch.siteTitle.trim() !== ""
          ? { siteTitle: patch.siteTitle.trim() }
          : {}),
        ...(patch.language !== undefined ? { language: normalizeLocale(patch.language) } : {}),
        ...(patch.oauthClientId !== undefined ? { oauthClientId: patch.oauthClientId.trim() } : {}),
      };

      // Auto-discover Account ID when the user provides an API token without specifying Account ID
      if (!next.accountId && activeTokenOf(next)) {
        try {
          const accRes = await fetch(`${normalizedBase}/accounts`, {
            headers: buildHostedHeaders(next),
          });
          if (accRes.ok) {
            const accounts = (await accRes.json()) as SafeAccountInfo[];
            if (accounts.length > 0 && accounts[0]?.id) {
              next.accountId = accounts[0].id;
            }
          }
        } catch {
          // Account ID remains user-editable
        }
      }

      writeHostedConfig(next);
      return toSafeSnapshot(next);
    },

    async startDeviceFlow(options?: { clientId?: string }): Promise<DeviceFlowStartResult> {
      const rt = await ensureRuntime();
      if (!rt.hosted) return baseAdapter.startDeviceFlow(options);
      const cfg = readHostedConfig();
      const clientId = options?.clientId?.trim() || cfg.oauthClientId || undefined;
      const res = await fetch(`${normalizedBase}/auth/oauth/device/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(clientId ? { clientId } : {}),
      });
      const data = (await res.json()) as DeviceFlowStartResult & {
        clientId?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      activeHostedClientId = data.clientId || clientId || "";
      return {
        sessionId: data.sessionId,
        userCode: data.userCode,
        verificationUri: data.verificationUri,
        ...(data.verificationUriComplete
          ? { verificationUriComplete: data.verificationUriComplete }
          : {}),
        expiresIn: data.expiresIn,
        interval: data.interval,
      };
    },

    async pollDeviceFlow(sessionId: string): Promise<DeviceFlowStatusResult> {
      const rt = await ensureRuntime();
      if (!rt.hosted) return baseAdapter.pollDeviceFlow(sessionId);
      const res = await fetch(`${normalizedBase}/auth/oauth/device/poll`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          deviceCode: sessionId,
          ...(activeHostedClientId ? { clientId: activeHostedClientId } : {}),
        }),
      });
      const data = (await res.json()) as {
        status: "pending" | "completed" | "error" | "cancelled";
        tokens?: {
          accessToken: string;
          refreshToken?: string;
          expiresAt?: string;
          userEmail?: string;
          clientId?: string;
        };
        accounts?: SafeAccountInfo[];
        error?: string;
      };
      if (!res.ok) {
        return { status: "error", error: data.error || `HTTP ${res.status}` };
      }
      if (data.status === "completed" && data.tokens) {
        const cur = readHostedConfig();
        const discoveredAccountId =
          cur.accountId || data.accounts?.[0]?.id || "";
        const next: HostedStoredConfig = {
          ...cur,
          accountId: discoveredAccountId,
          apiToken: "",
          oauthAccessToken: data.tokens.accessToken,
          oauthRefreshToken: data.tokens.refreshToken,
          oauthExpiresAt: data.tokens.expiresAt,
          oauthUserEmail: data.tokens.userEmail,
          oauthClientId: data.tokens.clientId || cur.oauthClientId,
        };
        writeHostedConfig(next);
        return {
          status: "completed",
          config: toSafeSnapshot(next),
          accounts: data.accounts ?? [],
        };
      }
      return {
        status: data.status,
        ...(data.error ? { error: data.error } : {}),
      };
    },

    async cancelDeviceFlow(sessionId: string): Promise<void> {
      const rt = await ensureRuntime();
      if (!rt.hosted) return baseAdapter.cancelDeviceFlow(sessionId);
      // Stateless Workers device flow requires no server-side cancellation.
    },

    async logout(): Promise<SafeConfigSnapshot> {
      const rt = await ensureRuntime();
      if (!rt.hosted) return baseAdapter.logout();
      const cur = readHostedConfig();
      const tokenToRevoke = cur.oauthRefreshToken || cur.oauthAccessToken;
      if (tokenToRevoke) {
        await fetch(`${normalizedBase}/auth/oauth/revoke`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: tokenToRevoke,
            ...(cur.oauthClientId ? { clientId: cur.oauthClientId } : {}),
          }),
        }).catch(() => {});
      }
      const next: HostedStoredConfig = {
        ...cur,
        apiToken: "",
        oauthAccessToken: undefined,
        oauthRefreshToken: undefined,
        oauthExpiresAt: undefined,
        oauthUserEmail: undefined,
      };
      writeHostedConfig(next);
      return toSafeSnapshot(next);
    },

    async verifyConnection(): Promise<ConnectionDiagnostics> {
      await ensureFreshHostedAuth();
      return baseAdapter.verifyConnection();
    },

    async listAccounts(): Promise<SafeAccountInfo[]> {
      await ensureFreshHostedAuth();
      return baseAdapter.listAccounts();
    },

    async listWorkers(): Promise<WorkerDiscoveryResult> {
      await ensureFreshHostedAuth();
      return baseAdapter.listWorkers();
    },

    async deployWorker(
      opts: { workerName?: string; rotateAuthSecret?: boolean },
      onProgress?: (event: ProgressEvent) => void,
    ): Promise<DeployWorkerResponse> {
      await ensureFreshHostedAuth();
      return baseAdapter.deployWorker(opts, onProgress);
    },

    async getUploadHistory(): Promise<UploadHistoryEntry[]> {
      const rt = await ensureRuntime();
      if (!rt.hosted) return baseAdapter.getUploadHistory();
      return readHostedHistory();
    },

    async clearUploadHistory(): Promise<void> {
      const rt = await ensureRuntime();
      if (!rt.hosted) return baseAdapter.clearUploadHistory();
      writeHostedHistory([]);
    },

    async uploadFile(
      request: AppUploadRequest,
      onProgress?: (event: ProgressEvent) => void,
    ): Promise<AppUploadResponse> {
      const rt = await ensureRuntime();
      await ensureFreshHostedAuth();
      const res = await baseAdapter.uploadFile(request, onProgress);
      if (rt.hosted && res.historyEntry) {
        const existing = readHostedHistory().filter(
          (item) =>
            !(
              item.slug === res.historyEntry.slug &&
              item.workerName === res.historyEntry.workerName
            ),
        );
        writeHostedHistory([res.historyEntry, ...existing]);
      }
      return res;
    },

    async listHostedFiles(workerName?: string): Promise<HostedFilesResult> {
      await ensureFreshHostedAuth();
      return baseAdapter.listHostedFiles(workerName);
    },

    async getFileStats(slug: string): Promise<TrackerSummary | null> {
      await ensureFreshHostedAuth();
      return baseAdapter.getFileStats(slug);
    },

    async deleteHostedFile(slug: string): Promise<{ deleted: boolean; slug: string }> {
      const rt = await ensureRuntime();
      await ensureFreshHostedAuth();
      const res = await baseAdapter.deleteHostedFile(slug);
      if (rt.hosted) {
        const remaining = readHostedHistory().filter((item) => item.slug !== res.slug);
        writeHostedHistory(remaining);
      }
      return res;
    },
  };
}

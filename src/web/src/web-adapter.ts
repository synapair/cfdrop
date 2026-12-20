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
  OAuthLoginResult,
  ProgressEvent,
  RuntimeInfo,
  SafeConfigSnapshot,
  SettingsUpdateInput,
  StorageMode,
  UploadHistoryEntry,
} from "../../shared/index.ts";

const HOSTED_CONFIG_KEY = "cfdrop.hosted.config.v1";
const HOSTED_HISTORY_KEY = "cfdrop.hosted.history.v1";
const MAX_HOSTED_HISTORY = 200;

interface HostedStoredConfig {
  accountId: string;
  apiToken: string;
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

function toSafeSnapshot(cfg: HostedStoredConfig): SafeConfigSnapshot {
  const hasCredentials = Boolean(cfg.accountId.trim() && cfg.apiToken.trim());
  return {
    accountId: cfg.accountId,
    authMode: hasCredentials ? "api-token" : "none",
    hasCredentials,
    maskedToken: maskToken(cfg.apiToken),
    workerName: cfg.workerName || DEFAULTS.WORKER_NAME,
    r2BucketName: cfg.r2BucketName || DEFAULTS.R2_BUCKET_NAME,
    storageMode: cfg.storageMode,
    kvNamespaceTitle: cfg.kvNamespaceTitle || DEFAULTS.KV_NAMESPACE_TITLE,
    defaultCache: cfg.defaultCache || "1h",
    defaultTrack: cfg.defaultTrack,
    ...(cfg.customDomain ? { customDomain: cfg.customDomain } : {}),
    siteTitle: cfg.siteTitle || DEFAULTS.SITE_TITLE,
    language: normalizeLocale(cfg.language),
    oauthClientId: "",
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

function buildHostedHeaders(): Record<string, string> {
  const cfg = readHostedConfig();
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
    ...(cfg.apiToken ? { "X-cfdrop-Api-Token": cfg.apiToken } : {}),
    "X-cfdrop-Config": encodeURIComponent(JSON.stringify(payload)),
  };
}

export function createWebAdapter(apiBase: string = "/api"): CfDropAdapter {
  let runtimePromise: Promise<RuntimeInfo> | null = null;
  let isHostedMode = false;

  const baseAdapter = createHttpAdapter({
    apiBase,
    getHeaders: () => (isHostedMode ? buildHostedHeaders() : {}),

    async loginWithBrowserPkce(client, options) {
      if (isHostedMode) {
        throw new Error(
          "Browser OAuth uses a localhost callback and is available in the CLI / Native Desktop App. Enter your Cloudflare Account ID and API Token below.",
        );
      }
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
      };
      writeHostedConfig(next);
      return toSafeSnapshot(next);
    },

    async logout(): Promise<SafeConfigSnapshot> {
      const rt = await ensureRuntime();
      if (!rt.hosted) return baseAdapter.logout();
      const cur = readHostedConfig();
      const next: HostedStoredConfig = { ...cur, apiToken: "" };
      writeHostedConfig(next);
      return toSafeSnapshot(next);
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

    async deleteHostedFile(slug: string): Promise<{ deleted: boolean; slug: string }> {
      const rt = await ensureRuntime();
      const res = await baseAdapter.deleteHostedFile(slug);
      if (rt.hosted) {
        const remaining = readHostedHistory().filter((item) => item.slug !== res.slug);
        writeHostedHistory(remaining);
      }
      return res;
    },
  };
}

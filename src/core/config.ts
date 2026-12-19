/**
 * Layered configuration loader for cfdrop.
 *
 * Resolution precedence (highest to lowest):
 *   1. Explicit overrides (CLI flags / GUI form inputs)
 *   2. Environment variables (`CF_API_TOKEN`, `CF_ACCOUNT_ID`, `CF_WORKER_NAME`, ...)
 *   3. Project config (`.cfdroprc.json` or `cfdrop.config.json` in cwd or ancestor directories)
 *   4. Global config (`~/.config/cfdrop/config.json` or `$XDG_CONFIG_HOME/cfdrop/config.json`)
 *   5. Built-in defaults (`DEFAULTS`)
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DEFAULT_LOCALE, normalizeLocale } from "../shared/i18n.ts";
import { DEFAULTS } from "../shared/types.ts";
import type {
  AuthMode,
  CfDropConfigFile,
  OAuthClientConfig,
  ResolvedConfig,
  StorageMode,
} from "../shared/types.ts";
import {
  CF_OAUTH_DEFAULTS,
  getOAuthTokenPath,
  isTokenExpiringSoon,
  loadOAuthTokens,
  refreshOAuthTokens,
  saveOAuthTokens,
} from "./oauth.ts";

const PROJECT_CONFIG_FILENAMES = [".cfdroprc.json", "cfdrop.config.json"] as const;

export function getGlobalConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  const xdgConfigHome = env.XDG_CONFIG_HOME?.trim();
  const baseDir = xdgConfigHome || join(homedir(), ".config");
  return join(baseDir, "cfdrop", "config.json");
}

async function readJsonConfigIfExists(filePath: string): Promise<CfDropConfigFile | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Config file "${filePath}" must contain a JSON object.`);
    }
    return parsed as CfDropConfigFile;
  } catch (err: unknown) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

/**
 * Search for a project-level config file starting from `startDir` and walking up to filesystem root.
 */
export async function findProjectConfigPath(startDir: string = process.cwd()): Promise<string | null> {
  let current = resolve(startDir);
  while (true) {
    for (const fileName of PROJECT_CONFIG_FILENAMES) {
      const candidate = join(current, fileName);
      const exists = await readJsonConfigIfExists(candidate);
      if (exists !== null) {
        return candidate;
      }
    }
    const parent = dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

function readEnvConfig(env: NodeJS.ProcessEnv): CfDropConfigFile {
  const cfg: CfDropConfigFile = {};
  const accountId = env.CFDROP_ACCOUNT_ID || env.CF_ACCOUNT_ID;
  const apiToken = env.CFDROP_API_TOKEN || env.CF_API_TOKEN;
  const workerName = env.CFDROP_WORKER_NAME || env.CF_WORKER_NAME;
  const r2Bucket = env.CFDROP_R2_BUCKET || env.CF_R2_BUCKET;
  const storageRaw = env.CFDROP_STORAGE_MODE || env.CF_STORAGE_MODE;
  const kvId = env.CFDROP_KV_NAMESPACE_ID || env.CF_KV_NAMESPACE_ID;
  const kvTitle = env.CFDROP_KV_NAMESPACE_TITLE || env.CF_KV_NAMESPACE_TITLE;
  const defaultCache = env.CFDROP_DEFAULT_CACHE || env.CF_DEFAULT_CACHE;
  const defaultTrack = env.CFDROP_DEFAULT_TRACK || env.CF_DEFAULT_TRACK;
  const customDomain = env.CFDROP_CUSTOM_DOMAIN || env.CF_CUSTOM_DOMAIN;
  const siteTitle = env.CFDROP_SITE_TITLE || env.CF_SITE_TITLE;
  const rawLang = env.CFDROP_LANG || env.CF_DROP_LANG;

  if (accountId) cfg.accountId = accountId.trim();
  if (apiToken) cfg.apiToken = apiToken.trim();
  if (workerName) cfg.workerName = workerName.trim();
  if (r2Bucket) cfg.r2BucketName = r2Bucket.trim();
  if (storageRaw) {
    const mode = storageRaw.trim().toLowerCase();
    if (mode === "auto" || mode === "r2" || mode === "kv") {
      cfg.storageMode = mode;
    }
  }
  if (kvId) cfg.kvNamespaceId = kvId.trim();
  if (kvTitle) cfg.kvNamespaceTitle = kvTitle.trim();
  if (defaultCache) cfg.defaultCache = defaultCache.trim();
  if (defaultTrack) {
    cfg.defaultTrack = ["1", "true", "yes"].includes(defaultTrack.trim().toLowerCase());
  }
  if (customDomain) cfg.customDomain = customDomain.trim();
  if (siteTitle) cfg.siteTitle = siteTitle.trim();
  if (rawLang) cfg.language = normalizeLocale(rawLang, DEFAULT_LOCALE);

  const oauth: OAuthClientConfig = {};
  if (env.CF_OAUTH_CLIENT_ID) oauth.clientId = env.CF_OAUTH_CLIENT_ID.trim();
  if (env.CF_OAUTH_CLIENT_SECRET) oauth.clientSecret = env.CF_OAUTH_CLIENT_SECRET.trim();
  if (env.CF_OAUTH_REDIRECT_URI) oauth.redirectUri = env.CF_OAUTH_REDIRECT_URI.trim();
  if (env.CF_OAUTH_ISSUER_URL) oauth.issuerUrl = env.CF_OAUTH_ISSUER_URL.trim();
  if (env.CF_OAUTH_SCOPES) {
    oauth.scopes = env.CF_OAUTH_SCOPES.split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (Object.keys(oauth).length > 0) {
    cfg.oauth = oauth;
  }

  return cfg;
}

export interface LoadConfigOptions {
  /** Directory to search for project-level config files (default: `process.cwd()`). */
  cwd?: string;
  /** Override environment variables (useful for tests or embedded runtimes). */
  env?: NodeJS.ProcessEnv;
  /** Highest-priority overrides (e.g. CLI flags or GUI settings). */
  overrides?: Partial<CfDropConfigFile>;
  /** Explicit global config file path override (useful for tests). */
  globalConfigPath?: string;
  /** Explicit OAuth token file path override (useful for tests). */
  oauthTokenPath?: string;
}

function mergeOAuthConfig(
  ...layers: Array<OAuthClientConfig | undefined>
): ResolvedConfig["oauth"] {
  const merged: OAuthClientConfig = {};
  for (const layer of layers) {
    if (!layer) continue;
    if (layer.clientId) merged.clientId = layer.clientId;
    if (layer.clientSecret) merged.clientSecret = layer.clientSecret;
    if (layer.redirectUri) merged.redirectUri = layer.redirectUri;
    if (layer.issuerUrl) merged.issuerUrl = layer.issuerUrl;
    if (layer.scopes && layer.scopes.length > 0) merged.scopes = layer.scopes;
  }
  const rawScopes = merged.scopes?.length ? merged.scopes : [...CF_OAUTH_DEFAULTS.SCOPES];
  // `workers-scripts.write` is not a scope the Cloudflare OAuth client may request
  // (dash.cloudflare.com responds with `invalid_scope`), so map it back to `workers-scripts.edit`.
  const normalizedScopes = Array.from(
    new Set(rawScopes.map((s) => (s === "workers-scripts.write" ? "workers-scripts.edit" : s))),
  );
  return {
    clientId: merged.clientId || CF_OAUTH_DEFAULTS.CLIENT_ID,
    ...(merged.clientSecret ? { clientSecret: merged.clientSecret } : {}),
    redirectUri: merged.redirectUri || CF_OAUTH_DEFAULTS.REDIRECT_URI,
    scopes: normalizedScopes,
    issuerUrl: (merged.issuerUrl || CF_OAUTH_DEFAULTS.ISSUER_URL).replace(/\/+$/, ""),
  };
}

/**
 * Load and merge configuration from all layers without throwing on missing credentials.
 * Call `assertCredentials(config)` before invoking Cloudflare API operations.
 */
export async function loadConfig(options: LoadConfigOptions = {}): Promise<ResolvedConfig> {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const loadedSources: string[] = [];

  const globalPath = options.globalConfigPath ?? getGlobalConfigPath(env);
  const globalCfg = (await readJsonConfigIfExists(globalPath)) ?? {};
  if (Object.keys(globalCfg).length > 0) {
    loadedSources.push(globalPath);
  }

  const projectPath = await findProjectConfigPath(cwd);
  const projectCfg = projectPath ? ((await readJsonConfigIfExists(projectPath)) ?? {}) : {};
  if (projectPath) {
    loadedSources.push(projectPath);
  }

  const envCfg = readEnvConfig(env);
  const overrides = options.overrides ?? {};

  const merged: CfDropConfigFile = {
    ...globalCfg,
    ...projectCfg,
    ...envCfg,
    ...Object.fromEntries(
      Object.entries(overrides).filter(([, value]) => value !== undefined && value !== ""),
    ),
  };

  const oauthTokenPath = options.oauthTokenPath ?? getOAuthTokenPath(env);
  const oauthTokens = await loadOAuthTokens(oauthTokenPath);
  const oauth = mergeOAuthConfig(
    globalCfg.oauth,
    projectCfg.oauth,
    envCfg.oauth,
    overrides.oauth,
  );

  // Determine effective authentication mode: explicit static API token takes precedence over OAuth session.
  const staticApiToken = merged.apiToken?.trim() ?? "";
  let authMode: AuthMode = "none";
  let effectiveToken = "";
  if (staticApiToken) {
    authMode = "api-token";
    effectiveToken = staticApiToken;
  } else if (oauthTokens?.accessToken) {
    authMode = "oauth";
    effectiveToken = oauthTokens.accessToken;
  }

  return {
    accountId: merged.accountId ?? "",
    apiToken: effectiveToken,
    authMode,
    oauth,
    ...(oauthTokens ? { oauthTokens } : {}),
    oauthTokenPath,
    workerName: merged.workerName || DEFAULTS.WORKER_NAME,
    r2BucketName: merged.r2BucketName || DEFAULTS.R2_BUCKET_NAME,
    storageMode: (merged.storageMode as StorageMode | undefined) || "auto",
    ...(merged.kvNamespaceId ? { kvNamespaceId: merged.kvNamespaceId } : {}),
    kvNamespaceTitle: merged.kvNamespaceTitle || DEFAULTS.KV_NAMESPACE_TITLE,
    defaultCache: merged.defaultCache || "1h",
    defaultTrack: merged.defaultTrack ?? false,
    ...(merged.customDomain ? { customDomain: merged.customDomain.replace(/\/+$/, "") } : {}),
    compatibilityDate: merged.compatibilityDate || DEFAULTS.COMPATIBILITY_DATE,
    siteTitle: merged.siteTitle || DEFAULTS.SITE_TITLE,
    language: normalizeLocale(merged.language, DEFAULT_LOCALE),
    loadedSources,
  };
}

/**
 * Ensure the active OAuth access token is fresh; silently refreshes and persists rotated
 * tokens when expiring within 60 seconds. No-op when using a static API token.
 */
export async function resolveValidAuthConfig(
  config: ResolvedConfig,
  fetchImpl?: typeof fetch,
): Promise<ResolvedConfig> {
  if (config.authMode !== "oauth" || !config.oauthTokens) {
    return config;
  }
  if (!isTokenExpiringSoon(config.oauthTokens)) {
    return config;
  }
  const refreshed = await refreshOAuthTokens(config.oauthTokens, {
    clientSecret: config.oauth.clientSecret,
    fetchImpl,
  });
  await saveOAuthTokens(config.oauthTokenPath, refreshed);
  config.oauthTokens = refreshed;
  config.apiToken = refreshed.accessToken;
  return config;
}

/**
 * Validate that required Cloudflare credentials exist before performing API operations.
 */
export function assertCredentials(config: ResolvedConfig): void {
  const missing: string[] = [];
  if (!config.accountId) missing.push("accountId (env: CF_ACCOUNT_ID)");
  if (!config.apiToken) missing.push("apiToken (env: CF_API_TOKEN or `cfdrop login`)");

  if (missing.length > 0) {
    throw new Error(
      `Missing Cloudflare credentials: ${missing.join(", ")}. ` +
        `Run \`cfdrop login\`, \`cfdrop setup\`, or set CF_ACCOUNT_ID / CF_API_TOKEN.`,
    );
  }
}

/**
 * Save configuration JSON to either global or project config file (for CLI/GUI settings screens).
 */
export async function saveConfigFile(
  filePath: string,
  config: CfDropConfigFile,
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(config, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600, // Protect API token with owner-only read/write permissions
  });
}

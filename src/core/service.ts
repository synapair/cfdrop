/**
 * High-level BYOA Application Service used by:
 * - The desktop app's Electron main process (`src/app/electron`)
 * - Local/Self-hosted Web App API Bridge (`src/web/server`)
 * - Custom Node.js / SDK integrations
 *
 * Encapsulates config loading/sanitization, OAuth PKCE & Device Flow sessions,
 * Worker discovery, upload execution with local history persistence, and Gateway operations
 * so GUI and Web behave identically while keeping secrets strictly in the local process.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  AppUploadResponse,
  ConnectionDiagnostics,
  DeployWorkerResponse,
  DeviceFlowStartResult,
  DeviceFlowStatusResult,
  HostedFilesResult,
  OAuthLoginResult,
  SafeAccountInfo,
  SafeConfigSnapshot,
  SettingsUpdateInput,
  WorkerDiscoveryResult,
  WorkerOption,
} from "../shared/adapter.ts";
import type {
  CfDropConfigFile,
  ProgressCallback,
  ResolvedConfig,
  StorageMode,
  TrackerSummary,
  UploadHistoryEntry,
} from "../shared/types.ts";
import { normalizeCustomDomain, validateSettingsInput } from "../shared/validation.ts";
import { CloudflareClient } from "./cloudflare-client.ts";
import {
  assertCredentials,
  findProjectConfigPath,
  getGlobalConfigPath,
  loadConfig,
  resolveValidAuthConfig,
  saveConfigFile,
} from "./config.ts";
import { deployGateway, resolveWorkerBaseUrl } from "./deploy.ts";
import {
  appendUploadHistory,
  clearUploadHistory,
  getUploadHistoryPath,
  loadUploadHistory,
  removeUploadHistoryEntry,
} from "./history.ts";
import {
  loginWithBrowserPkce,
  loginWithDeviceFlow,
  logoutOAuth,
  saveOAuthTokens,
} from "./oauth.ts";
import { deleteFile, getFileStats, listFiles, uploadFile, uploadFileFromPath } from "./uploader.ts";

export interface CoreServiceOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  globalConfigPath?: string;
  oauthTokenPath?: string;
  historyPath?: string;
  fetchImpl?: typeof fetch;
  /** Optional callback to open the browser during OAuth PKCE flow. */
  openExternalUrl?: (url: string) => void | Promise<void>;
}

interface DeviceSessionState {
  controller: AbortController;
  status: DeviceFlowStatusResult;
}

function maskToken(token: string): string | undefined {
  const trimmed = token.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 10) return "••••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

async function readExistingConfigFile(filePath: string): Promise<CfDropConfigFile> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as CfDropConfigFile;
    }
    return {};
  } catch {
    return {};
  }
}

export class CfDropCoreService {
  private readonly cwd: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly globalConfigPath?: string;
  private readonly oauthTokenPath?: string;
  private readonly historyPath: string;
  private readonly fetchImpl?: typeof fetch;
  private readonly openExternalUrl?: (url: string) => void | Promise<void>;
  private readonly deviceSessions = new Map<string, DeviceSessionState>();

  constructor(options: CoreServiceOptions = {}) {
    this.cwd = options.cwd ?? process.cwd();
    this.env = options.env ?? process.env;
    this.globalConfigPath = options.globalConfigPath;
    this.oauthTokenPath = options.oauthTokenPath;
    this.historyPath = options.historyPath ?? getUploadHistoryPath(this.env);
    this.fetchImpl = options.fetchImpl;
    this.openExternalUrl = options.openExternalUrl;
  }

  async loadResolvedConfig(overrides?: Partial<CfDropConfigFile>): Promise<ResolvedConfig> {
    return loadConfig({
      cwd: this.cwd,
      env: this.env,
      globalConfigPath: this.globalConfigPath,
      oauthTokenPath: this.oauthTokenPath,
      overrides,
    });
  }

  toSafeConfig(config: ResolvedConfig): SafeConfigSnapshot {
    return {
      accountId: config.accountId,
      authMode: config.authMode,
      hasCredentials: Boolean(config.accountId && config.apiToken),
      ...(config.oauthTokens?.userEmail ? { userEmail: config.oauthTokens.userEmail } : {}),
      ...(config.oauthTokens?.expiresAt ? { tokenExpiresAt: config.oauthTokens.expiresAt } : {}),
      ...(config.apiToken ? { maskedToken: maskToken(config.apiToken) } : {}),
      workerName: config.workerName,
      r2BucketName: config.r2BucketName,
      storageMode: config.storageMode,
      ...(config.kvNamespaceId ? { kvNamespaceId: config.kvNamespaceId } : {}),
      kvNamespaceTitle: config.kvNamespaceTitle,
      defaultCache: config.defaultCache,
      defaultTrack: config.defaultTrack,
      ...(config.customDomain ? { customDomain: config.customDomain } : {}),
      siteTitle: config.siteTitle,
      language: config.language,
      oauthClientId: config.oauth.clientId,
      oauthRedirectUri: config.oauth.redirectUri,
      loadedSources: config.loadedSources,
    };
  }

  async getSafeConfig(): Promise<SafeConfigSnapshot> {
    const config = await this.loadResolvedConfig();
    return this.toSafeConfig(config);
  }

  async updateSettings(patch: SettingsUpdateInput): Promise<SafeConfigSnapshot> {
    const invalid = Object.keys(validateSettingsInput(patch));
    if (invalid.length > 0) {
      throw new SettingsValidationError(invalid);
    }
    const projectPath = await findProjectConfigPath(this.cwd);
    const targetPath =
      patch.saveTarget === "project"
        ? projectPath ?? join(this.cwd, ".cfdroprc.json")
        : this.globalConfigPath ?? getGlobalConfigPath(this.env);

    const existing = await readExistingConfigFile(targetPath);
    await saveConfigFile(targetPath, applySettingsPatch(existing, patch));

    // A project config (.cfdroprc.json) is loaded on top of the global one, so a value saved
    // globally would be silently overridden by it. Update the keys the project file already
    // defines as well, so the change actually takes effect. Other project keys stay untouched.
    if (projectPath && projectPath !== targetPath) {
      const projectCfg = await readExistingConfigFile(projectPath);
      const patched = applySettingsPatch(projectCfg, patch);
      const updated: Record<string, unknown> = { ...projectCfg };
      let changed = false;
      for (const key of Object.keys(projectCfg) as Array<keyof CfDropConfigFile>) {
        if (JSON.stringify(patched[key]) === JSON.stringify(projectCfg[key])) continue;
        changed = true;
        if (patched[key] === undefined) delete updated[key];
        else updated[key] = patched[key];
      }
      if (changed) await saveConfigFile(projectPath, updated as CfDropConfigFile);
    }

    return this.getSafeConfig();
  }

  private async createClient(
    overrides?: Partial<CfDropConfigFile>,
  ): Promise<{ config: ResolvedConfig; client: CloudflareClient }> {
    const loaded = await this.loadResolvedConfig(overrides);
    const config = await resolveValidAuthConfig(loaded, this.fetchImpl);
    assertCredentials(config);
    const client = new CloudflareClient({
      accountId: config.accountId,
      apiToken: config.apiToken,
      fetchImpl: this.fetchImpl,
    });
    return { config, client };
  }

  async verifyConnection(): Promise<ConnectionDiagnostics> {
    const { client } = await this.createClient();
    return client.verifyConnection();
  }

  async listAccounts(): Promise<SafeAccountInfo[]> {
    const loaded = await this.loadResolvedConfig();
    const config = await resolveValidAuthConfig(loaded, this.fetchImpl);
    if (!config.apiToken) return [];
    return CloudflareClient.listAccountsWithToken(config.apiToken, {
      fetchImpl: this.fetchImpl,
    });
  }

  async listWorkers(): Promise<WorkerDiscoveryResult> {
    const config = await this.loadResolvedConfig();
    if (!config.accountId || !config.apiToken) {
      return {
        workers: [{ name: config.workerName, isConfiguredDefault: true }],
        customDomain: config.customDomain,
      };
    }
    try {
      const { client } = await this.createClient();
      const [scriptsResult, subdomainResult] = await Promise.allSettled([
        client.listWorkerScripts(),
        client.getWorkersSubdomain(),
      ]);

      const scripts = scriptsResult.status === "fulfilled" ? scriptsResult.value : [];
      const seen = new Set<string>();
      const workers: WorkerOption[] = scripts.map((s) => {
        seen.add(s.id);
        return {
          name: s.id,
          modifiedOn: s.modified_on,
          isConfiguredDefault: s.id === config.workerName,
        };
      });

      if (!seen.has(config.workerName)) {
        workers.unshift({
          name: config.workerName,
          isConfiguredDefault: true,
        });
      }

      return {
        workers,
        subdomain: subdomainResult.status === "fulfilled" ? subdomainResult.value : undefined,
        customDomain: config.customDomain,
      };
    } catch (err) {
      return {
        workers: [{ name: config.workerName, isConfiguredDefault: true }],
        customDomain: config.customDomain,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // ---------------------------------------------------------------------------
  // OAuth 2.0 Flows (Browser PKCE + Device Authorization Grant)
  // ---------------------------------------------------------------------------

  private async finalizeOAuthSession(
    tokenSet: Awaited<ReturnType<typeof loginWithBrowserPkce>>,
    oauthTokenPath: string,
  ): Promise<OAuthLoginResult> {
    await saveOAuthTokens(oauthTokenPath, tokenSet);

    let accounts: SafeAccountInfo[] = [];
    try {
      accounts = await CloudflareClient.listAccountsWithToken(tokenSet.accessToken, {
        fetchImpl: this.fetchImpl,
      });
    } catch {
      accounts = [];
    }

    const current = await this.loadResolvedConfig();
    if (!current.accountId && accounts.length > 0) {
      await this.updateSettings({
        accountId: accounts[0]!.id,
        clearApiToken: current.authMode === "api-token",
        saveTarget: "global",
      });
    } else if (current.authMode === "api-token") {
      await this.updateSettings({ clearApiToken: true, saveTarget: "global" });
    }

    const safeConfig = await this.getSafeConfig();
    return { config: safeConfig, accounts };
  }

  async loginWithBrowserPkce(options: {
    clientId?: string;
    onAuthUrl?: (info: { authorizeUrl: string; redirectUri: string }) => void | Promise<void>;
    signal?: AbortSignal;
  } = {}): Promise<OAuthLoginResult> {
    const config = await this.loadResolvedConfig();
    const clientId = options.clientId?.trim() || config.oauth.clientId;
    const tokenSet = await loginWithBrowserPkce({
      clientId,
      clientSecret: config.oauth.clientSecret,
      redirectUri: config.oauth.redirectUri,
      scopes: config.oauth.scopes,
      issuerUrl: config.oauth.issuerUrl,
      fetchImpl: this.fetchImpl,
      signal: options.signal,
      onAuthUrl: async (info) => {
        await options.onAuthUrl?.(info);
        if (!options.onAuthUrl && this.openExternalUrl) {
          await this.openExternalUrl(info.authorizeUrl);
        }
      },
    });
    return this.finalizeOAuthSession(tokenSet, config.oauthTokenPath);
  }

  async startDeviceFlow(options: { clientId?: string } = {}): Promise<DeviceFlowStartResult> {
    const config = await this.loadResolvedConfig();
    const clientId = options.clientId?.trim() || config.oauth.clientId;
    const sessionId = crypto.randomUUID();
    const controller = new AbortController();

    const state: DeviceSessionState = {
      controller,
      status: { status: "pending" },
    };
    this.deviceSessions.set(sessionId, state);

    let resolvePrompt!: (info: DeviceFlowStartResult) => void;
    let rejectPrompt!: (err: Error) => void;
    const promptReady = new Promise<DeviceFlowStartResult>((resolve, reject) => {
      resolvePrompt = resolve;
      rejectPrompt = reject;
    });

    let promptResolved = false;

    void loginWithDeviceFlow({
      clientId,
      clientSecret: config.oauth.clientSecret,
      scopes: config.oauth.scopes,
      issuerUrl: config.oauth.issuerUrl,
      fetchImpl: this.fetchImpl,
      signal: controller.signal,
      onDeviceCode: (info) => {
        promptResolved = true;
        resolvePrompt({
          sessionId,
          userCode: info.userCode,
          verificationUri: info.verificationUri,
          verificationUriComplete: info.verificationUriComplete,
          expiresIn: info.expiresIn,
          interval: info.interval,
        });
      },
    })
      .then(async (tokenSet) => {
        const result = await this.finalizeOAuthSession(tokenSet, config.oauthTokenPath);
        state.status = {
          status: "completed",
          config: result.config,
          accounts: result.accounts,
        };
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        if (!promptResolved) {
          rejectPrompt(err instanceof Error ? err : new Error(message));
          this.deviceSessions.delete(sessionId);
          return;
        }
        state.status = controller.signal.aborted
          ? { status: "cancelled" }
          : { status: "error", error: message };
      });

    return promptReady;
  }

  pollDeviceFlow(sessionId: string): DeviceFlowStatusResult {
    const session = this.deviceSessions.get(sessionId);
    if (!session) {
      return { status: "error", error: "Device login session not found or expired." };
    }
    if (session.status.status !== "pending") {
      const snapshot = session.status;
      this.deviceSessions.delete(sessionId);
      return snapshot;
    }
    return session.status;
  }

  cancelDeviceFlow(sessionId: string): void {
    const session = this.deviceSessions.get(sessionId);
    if (!session) return;
    session.controller.abort();
    session.status = { status: "cancelled" };
    this.deviceSessions.delete(sessionId);
  }

  async logout(): Promise<SafeConfigSnapshot> {
    const config = await this.loadResolvedConfig();
    await logoutOAuth({
      tokenPath: config.oauthTokenPath,
      clientSecret: config.oauth.clientSecret,
      fetchImpl: this.fetchImpl,
    });
    if (config.authMode === "api-token") {
      await this.updateSettings({ clearApiToken: true, saveTarget: "global" });
    }
    return this.getSafeConfig();
  }

  // ---------------------------------------------------------------------------
  // Upload, Deploy, History & Hosted Files
  // ---------------------------------------------------------------------------

  async uploadBuffer(
    params: {
      fileName: string;
      content: Uint8Array;
      contentType?: string;
      workerName?: string;
      slug?: string;
      cache?: string;
      expires?: string;
      password?: string;
      track?: boolean;
      storage?: StorageMode;
      forceDeploy?: boolean;
      sourcePath?: string;
    },
    onProgress?: ProgressCallback,
  ): Promise<AppUploadResponse> {
    const { config, client } = await this.createClient(
      params.workerName ? { workerName: params.workerName.trim() } : undefined,
    );

    const result = await uploadFile(
      config,
      {
        fileName: params.fileName,
        content: params.content,
        contentType: params.contentType,
        slug: params.slug,
        cache: params.cache,
        expires: params.expires,
        password: params.password,
        track: params.track,
        storage: params.storage,
        forceDeploy: params.forceDeploy,
        onProgress,
      },
      client,
    );

    const historyEntry: UploadHistoryEntry = {
      id: `${Date.now()}-${result.metadata.slug}`,
      slug: result.metadata.slug,
      publicUrl: result.publicUrl,
      workerName: config.workerName,
      fileName: result.metadata.fileName,
      contentType: result.metadata.contentType,
      size: result.metadata.size,
      storageBackend: result.storageBackend,
      cacheControl: result.metadata.cacheControl,
      effectiveCacheControl: result.effectiveCacheControl,
      ...(result.metadata.expiresAt ? { expiresAt: result.metadata.expiresAt } : {}),
      passwordProtected: Boolean(result.metadata.passwordHash),
      trackingEnabled: result.metadata.trackingEnabled,
      uploadedAt: result.metadata.createdAt,
      ...(params.sourcePath ? { sourcePath: params.sourcePath } : {}),
    };

    await appendUploadHistory(historyEntry, { filePath: this.historyPath });

    return {
      ...result,
      historyEntry,
    };
  }

  async uploadLocalPath(
    params: {
      filePath: string;
      fileName?: string;
      contentType?: string;
      workerName?: string;
      slug?: string;
      cache?: string;
      expires?: string;
      password?: string;
      track?: boolean;
      storage?: StorageMode;
      forceDeploy?: boolean;
    },
    onProgress?: ProgressCallback,
  ): Promise<AppUploadResponse> {
    const { config, client } = await this.createClient(
      params.workerName ? { workerName: params.workerName.trim() } : undefined,
    );

    const result = await uploadFileFromPath(
      config,
      params.filePath,
      {
        fileName: params.fileName,
        contentType: params.contentType,
        slug: params.slug,
        cache: params.cache,
        expires: params.expires,
        password: params.password,
        track: params.track,
        storage: params.storage,
        forceDeploy: params.forceDeploy,
        onProgress,
      },
      client,
    );

    const historyEntry: UploadHistoryEntry = {
      id: `${Date.now()}-${result.metadata.slug}`,
      slug: result.metadata.slug,
      publicUrl: result.publicUrl,
      workerName: config.workerName,
      fileName: result.metadata.fileName,
      contentType: result.metadata.contentType,
      size: result.metadata.size,
      storageBackend: result.storageBackend,
      cacheControl: result.metadata.cacheControl,
      effectiveCacheControl: result.effectiveCacheControl,
      ...(result.metadata.expiresAt ? { expiresAt: result.metadata.expiresAt } : {}),
      passwordProtected: Boolean(result.metadata.passwordHash),
      trackingEnabled: result.metadata.trackingEnabled,
      uploadedAt: result.metadata.createdAt,
      sourcePath: params.filePath,
    };

    await appendUploadHistory(historyEntry, { filePath: this.historyPath });

    return {
      ...result,
      historyEntry,
    };
  }

  async deployWorker(
    options: { workerName?: string; rotateAuthSecret?: boolean },
    onProgress?: ProgressCallback,
  ): Promise<DeployWorkerResponse> {
    const { config, client } = await this.createClient(
      options.workerName ? { workerName: options.workerName.trim() } : undefined,
    );
    const deployed = await deployGateway({
      config,
      client,
      rotateAuthSecret: options.rotateAuthSecret,
      onProgress,
    });
    return {
      workerName: deployed.workerName,
      workerBaseUrl: deployed.workerBaseUrl,
      kvNamespaceId: deployed.kvNamespaceId,
      r2BucketName: deployed.r2BucketName,
      storageBackend: deployed.storageBackend,
      r2FallbackUsed: deployed.r2FallbackUsed,
    };
  }

  async getUploadHistory(): Promise<UploadHistoryEntry[]> {
    return loadUploadHistory(this.historyPath);
  }

  async clearUploadHistory(): Promise<void> {
    await clearUploadHistory(this.historyPath);
  }

  async listHostedFiles(workerName?: string): Promise<HostedFilesResult> {
    const { config, client } = await this.createClient(
      workerName ? { workerName: workerName.trim() } : undefined,
    );
    const [files, workerBaseUrl] = await Promise.all([
      listFiles(config, client),
      resolveWorkerBaseUrl(config, client),
    ]);
    return {
      files,
      workerBaseUrl,
      workerName: config.workerName,
    };
  }

  async getFileStats(slug: string): Promise<TrackerSummary | null> {
    const { config, client } = await this.createClient();
    return getFileStats(config, slug, client);
  }

  async deleteHostedFile(slug: string): Promise<{ deleted: boolean; slug: string }> {
    const { config, client } = await this.createClient();
    const res = await deleteFile(config, slug, client);
    await removeUploadHistoryEntry(res.slug, { filePath: this.historyPath });
    return res;
  }
}

/** Applies a settings update to one config file's contents (pure; returns a new object). */
function applySettingsPatch(
  existing: CfDropConfigFile,
  patch: SettingsUpdateInput,
): CfDropConfigFile {
  const next: CfDropConfigFile = { ...existing };

  if (patch.accountId !== undefined) next.accountId = patch.accountId.trim() || undefined;
  if (patch.clearApiToken) {
    delete next.apiToken;
  } else if (patch.apiToken !== undefined && patch.apiToken.trim()) {
    next.apiToken = patch.apiToken.trim();
  }
  if (patch.workerName !== undefined) next.workerName = patch.workerName.trim() || undefined;
  if (patch.r2BucketName !== undefined) next.r2BucketName = patch.r2BucketName.trim() || undefined;
  if (patch.storageMode !== undefined) next.storageMode = patch.storageMode;
  if (patch.kvNamespaceTitle !== undefined) {
    next.kvNamespaceTitle = patch.kvNamespaceTitle.trim() || undefined;
  }
  if (patch.defaultCache !== undefined) next.defaultCache = patch.defaultCache.trim() || undefined;
  if (patch.defaultTrack !== undefined) next.defaultTrack = patch.defaultTrack;
  if (patch.customDomain !== undefined) {
    const domain = normalizeCustomDomain(patch.customDomain);
    if (domain) next.customDomain = domain;
    else delete next.customDomain;
  }
  if (patch.siteTitle !== undefined) next.siteTitle = patch.siteTitle.trim() || undefined;
  if (patch.language !== undefined) next.language = patch.language;
  if (patch.oauthClientId !== undefined) {
    const clientId = patch.oauthClientId.trim();
    next.oauth = {
      ...next.oauth,
      ...(clientId ? { clientId } : {}),
    };
  }
  return next;
}

/** Thrown by `updateSettings` when a field fails `validateSettingsInput`; nothing is saved. */
export class SettingsValidationError extends Error {
  readonly fields: string[];
  constructor(fields: string[]) {
    super(`Invalid settings: ${fields.join(", ")}.`);
    this.name = "SettingsValidationError";
    this.fields = fields;
  }
}

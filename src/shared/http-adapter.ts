/**
 * Shared HTTP + NDJSON adapter client used by both the Web App (`src/web`)
 * and the Native Desktop App (`src/app`).
 *
 * Each target supplies its own auth headers (e.g. `X-cfdrop-Token`),
 * PKCE login handler, and platform-specific methods (clipboard, external URLs, file picker).
 */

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
  RuntimeInfo,
  SafeAccountInfo,
  SafeConfigSnapshot,
  SettingsUpdateInput,
  WorkerDiscoveryResult,
} from "./adapter.ts";
import type { ProgressEvent, TrackerSummary, UploadHistoryEntry } from "./types.ts";

export type NdjsonFrame<T> =
  | { type: "progress"; event: ProgressEvent }
  | { type: "result"; data: T }
  | { type: "error"; error: string };

export interface HttpAdapterClient {
  base: string;
  apiJson: <T>(path: string, init?: RequestInit) => Promise<T>;
  readNdjsonStream: <T>(
    response: Response,
    onProgress?: (event: ProgressEvent) => void,
  ) => Promise<T>;
}

export interface CreateHttpAdapterOptions {
  apiBase?: string;
  /** Optional hook to inject headers (such as the native bridge auth token) on every request. */
  getHeaders?: () => Record<string, string>;
  /** Whether `/upload` may send a `localPath` without a browser `File` body (native app). */
  allowLocalPathUpload?: boolean;
  loginWithBrowserPkce: (
    client: HttpAdapterClient,
    options?: { clientId?: string },
  ) => Promise<OAuthLoginResult>;
  copyText: (client: HttpAdapterClient, text: string) => Promise<void>;
  openExternalUrl: (client: HttpAdapterClient, url: string) => Promise<void>;
  extras?: (client: HttpAdapterClient) => Partial<CfDropAdapter>;
}

export async function readNdjsonStream<T>(
  response: Response,
  onProgress?: (event: ProgressEvent) => void,
): Promise<T> {
  if (!response.ok) {
    const text = await response.text();
    let parsedError: string | undefined;
    try {
      const parsed = JSON.parse(text) as { error?: unknown };
      if (typeof parsed.error === "string" && parsed.error) {
        parsedError = parsed.error;
      }
    } catch {
      // Response body is plain text
    }
    throw new Error(parsedError || text || `HTTP ${response.status}`);
  }

  if (!response.body) {
    throw new Error("Streaming response body is unavailable.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: T | undefined;

  const handleLine = (raw: string) => {
    const line = raw.trim();
    if (!line) return;
    const frame = JSON.parse(line) as NdjsonFrame<T>;
    if (frame.type === "progress") {
      onProgress?.(frame.event);
    } else if (frame.type === "error") {
      throw new Error(frame.error);
    } else if (frame.type === "result") {
      finalResult = frame.data;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newlineIdx = buffer.indexOf("\n");
    while (newlineIdx !== -1) {
      handleLine(buffer.slice(0, newlineIdx));
      buffer = buffer.slice(newlineIdx + 1);
      newlineIdx = buffer.indexOf("\n");
    }
  }

  handleLine(buffer);

  if (finalResult === undefined) {
    throw new Error("Stream ended without a final result.");
  }
  return finalResult;
}

function mergeHeaders(
  baseHeaders: Record<string, string>,
  extra?: HeadersInit,
): Record<string, string> {
  const merged: Record<string, string> = { ...baseHeaders };
  if (extra) {
    new Headers(extra).forEach((value, key) => {
      merged[key] = value;
    });
  }
  return merged;
}

export function createHttpAdapter(options: CreateHttpAdapterOptions): CfDropAdapter {
  const base = (options.apiBase ?? "/api").replace(/\/+$/, "");
  const authHeaders = (extra?: HeadersInit) =>
    mergeHeaders(options.getHeaders ? options.getHeaders() : {}, extra);

  const apiJson = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const isBinary = init?.body instanceof Uint8Array || init?.body instanceof File;
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: authHeaders({
        Accept: "application/json",
        ...(init?.body && !isBinary ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      }),
    });

    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const errMsg =
        parsed && typeof parsed === "object" && "error" in parsed && typeof parsed.error === "string"
          ? parsed.error
          : text || `HTTP ${res.status}`;
      throw new Error(errMsg);
    }
    return parsed as T;
  };

  const client: HttpAdapterClient = { base, apiJson, readNdjsonStream };

  return {
    getRuntimeInfo: () => apiJson<RuntimeInfo>("/runtime"),
    getConfig: () => apiJson<SafeConfigSnapshot>("/config"),
    updateSettings: (patch: SettingsUpdateInput) =>
      apiJson<SafeConfigSnapshot>("/config", {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    verifyConnection: () =>
      apiJson<ConnectionDiagnostics>("/connection/verify", { method: "POST" }),
    listAccounts: () => apiJson<SafeAccountInfo[]>("/accounts"),
    listWorkers: () => apiJson<WorkerDiscoveryResult>("/workers"),

    loginWithBrowserPkce: (opts) => options.loginWithBrowserPkce(client, opts),
    startDeviceFlow: (opts?: { clientId?: string }) =>
      apiJson<DeviceFlowStartResult>("/auth/oauth/device/start", {
        method: "POST",
        body: JSON.stringify(opts ?? {}),
      }),
    pollDeviceFlow: (sessionId: string) =>
      apiJson<DeviceFlowStatusResult>(
        `/auth/oauth/device/status/${encodeURIComponent(sessionId)}`,
      ),
    cancelDeviceFlow: async (sessionId: string) => {
      await apiJson<{ ok: boolean }>(
        `/auth/oauth/device/cancel/${encodeURIComponent(sessionId)}`,
        { method: "POST" },
      );
    },
    logout: () => apiJson<SafeConfigSnapshot>("/auth/logout", { method: "POST" }),

    async uploadFile(
      request: AppUploadRequest,
      onProgress?: (event: ProgressEvent) => void,
    ): Promise<AppUploadResponse> {
      const hasLocalPath = Boolean(options.allowLocalPathUpload && request.file.localPath);
      const body = hasLocalPath ? undefined : request.file.browserFile;
      if (!hasLocalPath && !body) {
        throw new Error(
          options.allowLocalPathUpload
            ? "Upload requires a native file path or File object."
            : "Web upload requires a browser File object.",
        );
      }

      const meta = {
        fileName: request.file.fileName,
        ...(hasLocalPath ? { localPath: request.file.localPath } : {}),
        contentType: request.file.contentType,
        workerName: request.workerName,
        slug: request.slug,
        cache: request.cache,
        expires: request.expires,
        password: request.password,
        track: request.track,
        storage: request.storage,
        forceDeploy: request.forceDeploy,
      };

      const response = await fetch(`${base}/upload`, {
        method: "POST",
        headers: authHeaders({
          "Content-Type": "application/octet-stream",
          "X-cfdrop-Meta": encodeURIComponent(JSON.stringify(meta)),
        }),
        ...(body ? { body } : {}),
      });
      return readNdjsonStream<AppUploadResponse>(response, onProgress);
    },

    async deployWorker(
      opts: { workerName?: string; rotateAuthSecret?: boolean },
      onProgress?: (event: ProgressEvent) => void,
    ): Promise<DeployWorkerResponse> {
      const response = await fetch(`${base}/deploy`, {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(opts),
      });
      return readNdjsonStream<DeployWorkerResponse>(response, onProgress);
    },

    getUploadHistory: () => apiJson<UploadHistoryEntry[]>("/history"),
    clearUploadHistory: async () => {
      await apiJson<{ ok: boolean }>("/history", { method: "DELETE" });
    },
    listHostedFiles: (workerName?: string) => {
      const query = workerName ? `?worker=${encodeURIComponent(workerName)}` : "";
      return apiJson<HostedFilesResult>(`/files${query}`);
    },
    getFileStats: (slug: string) =>
      apiJson<TrackerSummary | null>(`/files/stats?slug=${encodeURIComponent(slug)}`),
    deleteHostedFile: (slug: string) =>
      apiJson<{ deleted: boolean; slug: string }>(`/files?slug=${encodeURIComponent(slug)}`, {
        method: "DELETE",
      }),

    copyText: (text: string) => options.copyText(client, text),
    openExternalUrl: (url: string) => options.openExternalUrl(client, url),
    ...(options.extras ? options.extras(client) : {}),
  };
}

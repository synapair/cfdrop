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
  TrackerSummary,
  UploadHistoryEntry,
  WorkerDiscoveryResult,
} from "../../../src/shared/index.ts";

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body && !(init.body instanceof Uint8Array) && !(init.body instanceof File)
        ? { "Content-Type": "application/json" }
        : {}),
      ...init?.headers,
    },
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
}

type NdjsonFrame<T> =
  | { type: "progress"; event: ProgressEvent }
  | { type: "result"; data: T }
  | { type: "error"; error: string };

async function readNdjsonStream<T>(
  response: Response,
  onProgress?: (event: ProgressEvent) => void,
): Promise<T> {
  if (!response.ok) {
    const text = await response.text();
    try {
      const parsed = JSON.parse(text) as { error?: string };
      throw new Error(parsed.error || text || `HTTP ${response.status}`);
    } catch (err) {
      if (err instanceof Error && err.message !== text) throw err;
      throw new Error(text || `HTTP ${response.status}`);
    }
  }

  if (!response.body) {
    throw new Error("Streaming response body is unavailable.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: T | undefined;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newlineIdx = buffer.indexOf("\n");
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      if (line) {
        const frame = JSON.parse(line) as NdjsonFrame<T>;
        if (frame.type === "progress") {
          onProgress?.(frame.event);
        } else if (frame.type === "error") {
          throw new Error(frame.error);
        } else if (frame.type === "result") {
          finalResult = frame.data;
        }
      }
      newlineIdx = buffer.indexOf("\n");
    }
  }

  if (buffer.trim()) {
    const frame = JSON.parse(buffer.trim()) as NdjsonFrame<T>;
    if (frame.type === "error") throw new Error(frame.error);
    if (frame.type === "result") finalResult = frame.data;
  }

  if (finalResult === undefined) {
    throw new Error("Stream ended without a final result.");
  }
  return finalResult;
}

export function createWebAdapter(apiBase: string = "/api"): CfDropAdapter {
  const base = apiBase.replace(/\/+$/, "");

  return {
    async getRuntimeInfo(): Promise<RuntimeInfo> {
      return apiJson<RuntimeInfo>(`${base}/runtime`);
    },

    async getConfig(): Promise<SafeConfigSnapshot> {
      return apiJson<SafeConfigSnapshot>(`${base}/config`);
    },

    async updateSettings(patch: SettingsUpdateInput): Promise<SafeConfigSnapshot> {
      return apiJson<SafeConfigSnapshot>(`${base}/config`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
    },

    async verifyConnection(): Promise<ConnectionDiagnostics> {
      return apiJson<ConnectionDiagnostics>(`${base}/connection/verify`, {
        method: "POST",
      });
    },

    async listAccounts(): Promise<SafeAccountInfo[]> {
      return apiJson<SafeAccountInfo[]>(`${base}/accounts`);
    },

    async listWorkers(): Promise<WorkerDiscoveryResult> {
      return apiJson<WorkerDiscoveryResult>(`${base}/workers`);
    },

    async loginWithBrowserPkce(options?: { clientId?: string }): Promise<OAuthLoginResult> {
      const started = await apiJson<{ sessionId: string; authorizeUrl: string }>(
        `${base}/auth/oauth/pkce/start`,
        {
          method: "POST",
          body: JSON.stringify(options ?? {}),
        },
      );

      // Open Cloudflare OAuth authorization screen in a new browser tab
      window.open(started.authorizeUrl, "_blank", "noopener,noreferrer");

      return apiJson<OAuthLoginResult>(
        `${base}/auth/oauth/pkce/wait/${encodeURIComponent(started.sessionId)}`,
        { method: "GET" },
      );
    },

    async startDeviceFlow(options?: { clientId?: string }): Promise<DeviceFlowStartResult> {
      return apiJson<DeviceFlowStartResult>(`${base}/auth/oauth/device/start`, {
        method: "POST",
        body: JSON.stringify(options ?? {}),
      });
    },

    async pollDeviceFlow(sessionId: string): Promise<DeviceFlowStatusResult> {
      return apiJson<DeviceFlowStatusResult>(
        `${base}/auth/oauth/device/status/${encodeURIComponent(sessionId)}`,
      );
    },

    async cancelDeviceFlow(sessionId: string): Promise<void> {
      await apiJson<{ ok: boolean }>(
        `${base}/auth/oauth/device/cancel/${encodeURIComponent(sessionId)}`,
        { method: "POST" },
      );
    },

    async logout(): Promise<SafeConfigSnapshot> {
      return apiJson<SafeConfigSnapshot>(`${base}/auth/logout`, { method: "POST" });
    },

    async uploadFile(
      request: AppUploadRequest,
      onProgress?: (event: ProgressEvent) => void,
    ): Promise<AppUploadResponse> {
      if (!request.file.browserFile) {
        throw new Error("Web upload requires a browser File object.");
      }

      const meta = {
        fileName: request.file.fileName,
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
        headers: {
          "Content-Type": "application/octet-stream",
          "X-cfdrop-Meta": encodeURIComponent(JSON.stringify(meta)),
        },
        body: request.file.browserFile,
      });

      return readNdjsonStream<AppUploadResponse>(response, onProgress);
    },

    async deployWorker(
      options: { workerName?: string; rotateAuthSecret?: boolean },
      onProgress?: (event: ProgressEvent) => void,
    ): Promise<DeployWorkerResponse> {
      const response = await fetch(`${base}/deploy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(options),
      });
      return readNdjsonStream<DeployWorkerResponse>(response, onProgress);
    },

    async getUploadHistory(): Promise<UploadHistoryEntry[]> {
      return apiJson<UploadHistoryEntry[]>(`${base}/history`);
    },

    async clearUploadHistory(): Promise<void> {
      await apiJson<{ ok: boolean }>(`${base}/history`, { method: "DELETE" });
    },

    async listHostedFiles(workerName?: string): Promise<HostedFilesResult> {
      const query = workerName ? `?worker=${encodeURIComponent(workerName)}` : "";
      return apiJson<HostedFilesResult>(`${base}/files${query}`);
    },

    async getFileStats(slug: string): Promise<TrackerSummary | null> {
      return apiJson<TrackerSummary | null>(
        `${base}/files/stats?slug=${encodeURIComponent(slug)}`,
      );
    },

    async deleteHostedFile(slug: string): Promise<{ deleted: boolean; slug: string }> {
      return apiJson<{ deleted: boolean; slug: string }>(
        `${base}/files?slug=${encodeURIComponent(slug)}`,
        { method: "DELETE" },
      );
    },

    async copyText(text: string): Promise<void> {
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

    async openExternalUrl(url: string): Promise<void> {
      window.open(url, "_blank", "noopener,noreferrer");
    },
  };
}

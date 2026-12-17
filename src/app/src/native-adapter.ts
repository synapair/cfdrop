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
  StagedUploadFile,
  TrackerSummary,
  UploadHistoryEntry,
  WorkerDiscoveryResult,
} from "../../../src/shared/index.ts";

function getBridgeToken(): string {
  const meta = document.querySelector('meta[name="cfdrop-token"]');
  if (meta) {
    const val = meta.getAttribute("content")?.trim();
    if (val) return val;
  }
  const params = new URLSearchParams(window.location.search);
  return params.get("token")?.trim() ?? "";
}

function authHeaders(extra?: HeadersInit): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = getBridgeToken();
  if (token) {
    headers["X-cfdrop-Token"] = token;
  }
  if (extra) {
    const h = new Headers(extra);
    h.forEach((v, k) => {
      headers[k] = v;
    });
  }
  return headers;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const isBinary = init?.body instanceof Uint8Array || init?.body instanceof File;
  const res = await fetch(url, {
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

export function createNativeAdapter(apiBase: string = "/api"): CfDropAdapter {
  const base = apiBase.replace(/\/+$/, "");

  return {
    getRuntimeInfo: () => apiJson<RuntimeInfo>(`${base}/runtime`),
    getConfig: () => apiJson<SafeConfigSnapshot>(`${base}/config`),
    updateSettings: (patch: SettingsUpdateInput) =>
      apiJson<SafeConfigSnapshot>(`${base}/config`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    verifyConnection: () =>
      apiJson<ConnectionDiagnostics>(`${base}/connection/verify`, { method: "POST" }),
    listAccounts: () => apiJson<SafeAccountInfo[]>(`${base}/accounts`),
    listWorkers: () => apiJson<WorkerDiscoveryResult>(`${base}/workers`),

    loginWithBrowserPkce: (options?: { clientId?: string }) =>
      apiJson<OAuthLoginResult>(`${base}/auth/oauth/pkce`, {
        method: "POST",
        body: JSON.stringify(options ?? {}),
      }),
    startDeviceFlow: (options?: { clientId?: string }) =>
      apiJson<DeviceFlowStartResult>(`${base}/auth/oauth/device/start`, {
        method: "POST",
        body: JSON.stringify(options ?? {}),
      }),
    pollDeviceFlow: (sessionId: string) =>
      apiJson<DeviceFlowStatusResult>(
        `${base}/auth/oauth/device/status/${encodeURIComponent(sessionId)}`,
      ),
    cancelDeviceFlow: async (sessionId: string) => {
      await apiJson<{ ok: boolean }>(
        `${base}/auth/oauth/device/cancel/${encodeURIComponent(sessionId)}`,
        { method: "POST" },
      );
    },
    logout: () => apiJson<SafeConfigSnapshot>(`${base}/auth/logout`, { method: "POST" }),

    async uploadFile(
      request: AppUploadRequest,
      onProgress?: (event: ProgressEvent) => void,
    ): Promise<AppUploadResponse> {
      const meta = {
        fileName: request.file.fileName,
        localPath: request.file.localPath,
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

      const body = request.file.localPath ? undefined : request.file.browserFile;
      if (!request.file.localPath && !body) {
        throw new Error("Upload requires a native file path or File object.");
      }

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
      options: { workerName?: string; rotateAuthSecret?: boolean },
      onProgress?: (event: ProgressEvent) => void,
    ): Promise<DeployWorkerResponse> {
      const response = await fetch(`${base}/deploy`, {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(options),
      });
      return readNdjsonStream<DeployWorkerResponse>(response, onProgress);
    },

    getUploadHistory: () => apiJson<UploadHistoryEntry[]>(`${base}/history`),
    clearUploadHistory: async () => {
      await apiJson<{ ok: boolean }>(`${base}/history`, { method: "DELETE" });
    },
    listHostedFiles: (workerName?: string) => {
      const query = workerName ? `?worker=${encodeURIComponent(workerName)}` : "";
      return apiJson<HostedFilesResult>(`${base}/files${query}`);
    },
    getFileStats: (slug: string) =>
      apiJson<TrackerSummary | null>(`${base}/files/stats?slug=${encodeURIComponent(slug)}`),
    deleteHostedFile: (slug: string) =>
      apiJson<{ deleted: boolean; slug: string }>(
        `${base}/files?slug=${encodeURIComponent(slug)}`,
        { method: "DELETE" },
      ),

    async copyText(text: string): Promise<void> {
      try {
        await apiJson<{ ok: boolean }>(`${base}/native/copy`, {
          method: "POST",
          body: JSON.stringify({ text }),
        });
      } catch {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        }
      }
    },

    async openExternalUrl(url: string): Promise<void> {
      await apiJson<{ ok: boolean }>(`${base}/native/open-external`, {
        method: "POST",
        body: JSON.stringify({ url }),
      });
    },

    pickLocalFiles: () =>
      apiJson<StagedUploadFile[]>(`${base}/native/pick-files`, { method: "POST" }),

    consumePendingOpenedFiles: () =>
      apiJson<StagedUploadFile[]>(`${base}/native/open-with/consume`),

    onExternalFilesOpened(handler: (files: StagedUploadFile[]) => void): () => void {
      const token = getBridgeToken();
      const source = new EventSource(
        `${base}/native/events?token=${encodeURIComponent(token)}`,
      );
      const onFiles = (ev: MessageEvent) => {
        try {
          const files = JSON.parse(String(ev.data)) as StagedUploadFile[];
          if (Array.isArray(files) && files.length > 0) {
            handler(files);
          }
        } catch {
          // Ignore malformed event payloads
        }
      };
      source.addEventListener("external-files", onFiles);
      return () => {
        source.removeEventListener("external-files", onFiles);
        source.close();
      };
    },
  };
}

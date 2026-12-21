/**
 * Local BYOA Web App Server & API Bridge for cfdrop.
 *
 * Bridges browser requests (which cannot directly call Cloudflare REST API v4 due to CORS)
 * straight to `CfDropCoreService` on `127.0.0.1`, keeping OAuth tokens and API credentials
 * exclusively on the user's machine (`~/.config/cfdrop/`, chmod 0600).
 *
 * Also serves the production Vite build (`src/web/dist/`) when present.
 */

import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CfDropCoreService, SettingsValidationError } from "../../core/service.ts";
import type { CoreServiceOptions } from "../../core/service.ts";
import type { OAuthLoginResult, RuntimeInfo, SettingsUpdateInput } from "../../shared/adapter.ts";
import { APP_DISPLAY_NAME, DEFAULTS } from "../../shared/constants.ts";
import { detectMimeType } from "../../shared/mime.ts";
import { BASE_SECURITY_HEADERS, buildContentSecurityPolicy } from "../security.ts";
import type { ProgressEvent, StorageMode } from "../../shared/types.ts";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const DEFAULT_STATIC_DIR = resolve(__dirname, "../dist");
const MAX_UPLOAD_BYTES = 300 * 1024 * 1024; // 300 MB R2 single-object REST limit

export interface WebServerOptions {
  host?: string;
  port?: number;
  staticDir?: string;
  service?: CfDropCoreService;
  serviceOptions?: CoreServiceOptions;
  /**
   * Extra host names the server answers to, besides localhost / 127.0.0.1 / [::1]
   * (for example a LAN name when listening on 0.0.0.0).
   */
  allowedHosts?: string[];
}

/** An error with the HTTP status it should be reported with. */
class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface PkcePendingSession {
  promise: Promise<OAuthLoginResult>;
  controller: AbortController;
}

const LOCAL_HOSTNAMES = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function hostnameOf(hostHeader: string): string {
  const value = hostHeader.trim().toLowerCase();
  if (value.startsWith("[")) return value.slice(0, value.indexOf("]") + 1);
  return value.split(":")[0] ?? "";
}

/**
 * Guards against DNS rebinding: a web page can point its own domain at 127.0.0.1, and its
 * requests would then pass an Origin == Host check. Only answer to names that are known to
 * resolve to this machine.
 */
function isAllowedHost(req: IncomingMessage, allowedHosts: ReadonlySet<string>): boolean {
  const host = req.headers.host;
  if (!host) return false;
  return allowedHosts.has(hostnameOf(host));
}

function isAllowedApiRequest(req: IncomingMessage): boolean {
  const secFetchSite = req.headers["sec-fetch-site"];
  if (secFetchSite === "cross-site") {
    return false;
  }
  const rawOrigin = req.headers.origin;
  if (!rawOrigin) {
    return true;
  }
  try {
    const originUrl = new URL(rawOrigin);
    if (LOCAL_HOSTNAMES.has(originUrl.hostname)) {
      return true;
    }
    const reqHost = (req.headers.host ?? "").split(":")[0]?.trim().toLowerCase();
    return Boolean(reqHost && originUrl.hostname.toLowerCase() === reqHost);
  } catch {
    return false;
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...BASE_SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendError(res: ServerResponse, status: number, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  sendJson(res, status, { error: message });
}

async function readBuffer(req: IncomingMessage, maxBytes: number): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new HttpError(413, `Payload exceeds maximum allowed size (${maxBytes} bytes).`);
    }
    chunks.push(buf);
  }
  const combined = Buffer.concat(chunks, total);
  return new Uint8Array(combined.buffer, combined.byteOffset, combined.byteLength);
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const bytes = await readBuffer(req, 1024 * 1024);
  const text = new TextDecoder().decode(bytes).trim();
  if (!text) return {} as T;
  return parseJson<T>(text);
}

function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

async function tryServeStatic(
  staticDir: string,
  pathname: string,
  res: ServerResponse,
): Promise<boolean> {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const resolvedPath = resolve(staticDir, `.${safePath}`);
  if (!resolvedPath.startsWith(resolve(staticDir))) {
    return false;
  }

  let target = resolvedPath;
  try {
    const info = await stat(target);
    if (info.isDirectory()) {
      target = join(target, "index.html");
    }
  } catch {
    // SPA fallback to index.html for client-side routes without file extension
    if (!extname(safePath)) {
      target = join(staticDir, "index.html");
    } else {
      return false;
    }
  }

  try {
    const data = await readFile(target);
    const isHtml = target.endsWith(".html");
    res.writeHead(200, {
      ...BASE_SECURITY_HEADERS,
      "Content-Type": detectMimeType(target),
      // Only Vite's hashed files under /assets/ may be cached forever.
      "Cache-Control": target.startsWith(join(staticDir, "assets"))
        ? "public, max-age=31536000, immutable"
        : "no-cache",
      ...(isHtml
        ? { "Content-Security-Policy": await buildContentSecurityPolicy(data.toString("utf8")) }
        : {}),
    });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

async function streamNdjson<T>(
  res: ServerResponse,
  run: (onProgress: (event: ProgressEvent) => void) => Promise<T>,
): Promise<void> {
  res.writeHead(200, {
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Cache-Control": "no-store",
  });
  const writeFrame = (frame: unknown) => {
    res.write(`${JSON.stringify(frame)}\n`);
  };
  try {
    const result = await run((event) => writeFrame({ type: "progress", event }));
    writeFrame({ type: "result", data: result });
  } catch (err) {
    writeFrame({
      type: "error",
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    res.end();
  }
}

async function handleAuthRoute(
  method: string,
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
  service: CfDropCoreService,
  pkceSessions: Map<string, PkcePendingSession>,
): Promise<boolean> {
  if (method === "POST" && pathname === "/api/auth/oauth/pkce/start") {
    const body = await readJsonBody<{ clientId?: string }>(req);
    const sessionId = crypto.randomUUID();
    const controller = new AbortController();

    let resolveAuthUrl!: (authorizeUrl: string) => void;
    let rejectAuthUrl!: (err: Error) => void;
    const authUrlReady = new Promise<string>((resolveUrl, rejectUrl) => {
      resolveAuthUrl = resolveUrl;
      rejectAuthUrl = rejectUrl;
    });

    let urlSent = false;
    const promise = service.loginWithBrowserPkce({
      clientId: body.clientId,
      signal: controller.signal,
      onAuthUrl: ({ authorizeUrl }) => {
        urlSent = true;
        resolveAuthUrl(authorizeUrl);
      },
    });

    promise.catch((err) => {
      if (!urlSent) {
        rejectAuthUrl(err instanceof Error ? err : new Error(String(err)));
      }
    });

    pkceSessions.set(sessionId, { promise, controller });
    const authorizeUrl = await authUrlReady;
    sendJson(res, 200, { sessionId, authorizeUrl });
    return true;
  }

  if (method === "GET" && pathname.startsWith("/api/auth/oauth/pkce/wait/")) {
    const sessionId = decodeURIComponent(pathname.slice("/api/auth/oauth/pkce/wait/".length));
    const session = pkceSessions.get(sessionId);
    if (!session) {
      sendError(res, 404, "OAuth PKCE session not found.");
      return true;
    }
    try {
      const result = await session.promise;
      pkceSessions.delete(sessionId);
      sendJson(res, 200, result);
    } catch (err) {
      pkceSessions.delete(sessionId);
      sendError(res, 400, err);
    }
    return true;
  }

  if (method === "POST" && pathname === "/api/auth/oauth/device/start") {
    const body = await readJsonBody<{ clientId?: string }>(req);
    sendJson(res, 200, await service.startDeviceFlow({ clientId: body.clientId }));
    return true;
  }

  if (method === "GET" && pathname.startsWith("/api/auth/oauth/device/status/")) {
    const sessionId = decodeURIComponent(pathname.slice("/api/auth/oauth/device/status/".length));
    sendJson(res, 200, service.pollDeviceFlow(sessionId));
    return true;
  }

  if (method === "POST" && pathname.startsWith("/api/auth/oauth/device/cancel/")) {
    const sessionId = decodeURIComponent(pathname.slice("/api/auth/oauth/device/cancel/".length));
    service.cancelDeviceFlow(sessionId);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (method === "POST" && pathname === "/api/auth/logout") {
    sendJson(res, 200, await service.logout());
    return true;
  }

  return false;
}

async function handleUploadRoute(
  req: IncomingMessage,
  res: ServerResponse,
  service: CfDropCoreService,
): Promise<void> {
  const rawMetaHeader = req.headers["x-cfdrop-meta"];
  if (typeof rawMetaHeader !== "string" || !rawMetaHeader) {
    sendError(res, 400, "Missing X-cfdrop-Meta header.");
    return;
  }
  let decodedMeta: string;
  try {
    decodedMeta = decodeURIComponent(rawMetaHeader);
  } catch {
    throw new HttpError(400, "X-cfdrop-Meta header is not valid URI-encoded JSON.");
  }
  const meta = parseJson<{
    fileName: string;
    contentType?: string;
    workerName?: string;
    slug?: string;
    cache?: string;
    expires?: string;
    password?: string;
    track?: boolean;
    storage?: StorageMode;
    forceDeploy?: boolean;
  }>(decodedMeta);

  const content = await readBuffer(req, MAX_UPLOAD_BYTES);
  await streamNdjson(res, (onProgress) => service.uploadBuffer({ ...meta, content }, onProgress));
}

export function createWebApiServer(options: WebServerOptions = {}): Server {
  const service = options.service ?? new CfDropCoreService(options.serviceOptions);
  const staticDir = options.staticDir ?? DEFAULT_STATIC_DIR;
  const pkceSessions = new Map<string, PkcePendingSession>();
  const allowedHosts = new Set([
    ...LOCAL_HOSTNAMES,
    ...(options.allowedHosts ?? []).map((name) => name.trim().toLowerCase()),
  ]);

  const server = createServer(async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase();
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;

    try {
      if (!isAllowedHost(req, allowedHosts)) {
        sendError(res, 421, "Unknown host. Open CF Drop at http://127.0.0.1 or http://localhost.");
        return;
      }
      if (pathname.startsWith("/api/") && !isAllowedApiRequest(req)) {
        sendError(res, 403, "Cross-origin API requests are forbidden.");
        return;
      }

      // Runtime & Config
      if (method === "GET" && pathname === "/api/runtime") {
        const info: RuntimeInfo = {
          platform: "web",
          os: "browser",
          version: DEFAULTS.GATEWAY_VERSION,
          supportsOpenWith: false,
          supportsNativeFilePicker: false,
        };
        sendJson(res, 200, info);
        return;
      }
      if (method === "GET" && pathname === "/api/config") {
        sendJson(res, 200, await service.getSafeConfig());
        return;
      }
      if (method === "PATCH" && pathname === "/api/config") {
        const patch = await readJsonBody<SettingsUpdateInput>(req);
        try {
          sendJson(res, 200, await service.updateSettings(patch));
        } catch (err) {
          if (err instanceof SettingsValidationError) {
            sendJson(res, 400, { error: err.message, fields: err.fields });
            return;
          }
          throw err;
        }
        return;
      }
      if (method === "POST" && pathname === "/api/connection/verify") {
        sendJson(res, 200, await service.verifyConnection());
        return;
      }
      if (method === "GET" && pathname === "/api/accounts") {
        sendJson(res, 200, await service.listAccounts());
        return;
      }
      if (method === "GET" && pathname === "/api/workers") {
        sendJson(res, 200, await service.listWorkers());
        return;
      }

      // OAuth 2.0 & Logout
      if (await handleAuthRoute(method, pathname, req, res, service, pkceSessions)) {
        return;
      }

      // Upload & Deploy (NDJSON streaming progress)
      if (method === "POST" && pathname === "/api/upload") {
        await handleUploadRoute(req, res, service);
        return;
      }
      if (method === "POST" && pathname === "/api/deploy") {
        const body = await readJsonBody<{ workerName?: string; rotateAuthSecret?: boolean }>(req);
        await streamNdjson(res, (onProgress) => service.deployWorker(body, onProgress));
        return;
      }

      // History & Remote Hosted Files
      if (method === "GET" && pathname === "/api/history") {
        sendJson(res, 200, await service.getUploadHistory());
        return;
      }
      if (method === "DELETE" && pathname === "/api/history") {
        await service.clearUploadHistory();
        sendJson(res, 200, { ok: true });
        return;
      }
      if (method === "GET" && pathname === "/api/files") {
        const worker = url.searchParams.get("worker") ?? undefined;
        sendJson(res, 200, await service.listHostedFiles(worker));
        return;
      }
      if (method === "GET" && pathname === "/api/files/stats") {
        const slug = url.searchParams.get("slug");
        if (!slug) {
          sendError(res, 400, "Missing slug query parameter.");
          return;
        }
        sendJson(res, 200, await service.getFileStats(slug));
        return;
      }
      if (method === "DELETE" && pathname === "/api/files") {
        const slug = url.searchParams.get("slug");
        if (!slug) {
          sendError(res, 400, "Missing slug query parameter.");
          return;
        }
        sendJson(res, 200, await service.deleteHostedFile(slug));
        return;
      }

      if (pathname.startsWith("/api/")) {
        sendError(res, 404, `Not found: ${method} ${pathname}`);
        return;
      }

      // Static built SPA assets
      if (method === "GET" || method === "HEAD") {
        if (await tryServeStatic(staticDir, pathname, res)) return;
      }

      sendError(res, 404, `Not found: ${method} ${pathname}`);
    } catch (err) {
      if (!res.headersSent) {
        sendError(res, err instanceof HttpError ? err.status : 500, err);
      } else {
        res.end();
      }
    }
  });

  return server;
}

// Direct CLI execution: `node src/web/server/index.ts`
const isDirectEntry =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  const host = process.env.CFDROP_WEB_HOST || process.env.CF_DROP_WEB_HOST || "127.0.0.1";
  const port = Number(
    process.env.CFDROP_WEB_PORT || process.env.CF_DROP_WEB_PORT || process.env.PORT || 4173,
  );
  const server = createWebApiServer({
    // When bound to a specific non-local name or address, answer to it as well.
    allowedHosts: host === "0.0.0.0" || host === "::" ? [] : [host],
  });
  server.listen(port, host, () => {
    console.log(`${APP_DISPLAY_NAME} Web App listening at http://${host}:${port}`);
  });
}

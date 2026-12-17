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
import { CfDropCoreService } from "../../../src/core/service.ts";
import type { CoreServiceOptions } from "../../../src/core/service.ts";
import type {
  OAuthLoginResult,
  RuntimeInfo,
  SettingsUpdateInput,
} from "../../../src/shared/adapter.ts";
import { detectMimeType } from "../../../src/shared/mime.ts";
import type { ProgressEvent, StorageMode } from "../../../src/shared/types.ts";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const DEFAULT_STATIC_DIR = resolve(__dirname, "../dist");
const MAX_UPLOAD_BYTES = 300 * 1024 * 1024; // 300 MB R2 single-object REST limit

export interface WebServerOptions {
  host?: string;
  port?: number;
  staticDir?: string;
  service?: CfDropCoreService;
  serviceOptions?: CoreServiceOptions;
}

interface PkcePendingSession {
  promise: Promise<OAuthLoginResult>;
  controller: AbortController;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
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
      throw new Error(`Payload exceeds maximum allowed size (${maxBytes} bytes).`);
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
  return JSON.parse(text) as T;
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
    res.writeHead(200, {
      "Content-Type": detectMimeType(target),
      "Cache-Control": target.endsWith("index.html") ? "no-cache" : "public, max-age=31536000, immutable",
    });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

export function createWebApiServer(options: WebServerOptions = {}): Server {
  const service = options.service ?? new CfDropCoreService(options.serviceOptions);
  const staticDir = options.staticDir ?? DEFAULT_STATIC_DIR;
  const pkceSessions = new Map<string, PkcePendingSession>();

  const server = createServer(async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase();
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;

    try {
      // -----------------------------------------------------------------------
      // Runtime & Config
      // -----------------------------------------------------------------------
      if (method === "GET" && pathname === "/api/runtime") {
        const info: RuntimeInfo = {
          platform: "web",
          os: "browser",
          version: "0.1.0",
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
        sendJson(res, 200, await service.updateSettings(patch));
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

      // -----------------------------------------------------------------------
      // OAuth 2.0 PKCE + Device Flow + Logout
      // -----------------------------------------------------------------------
      if (method === "POST" && pathname === "/api/auth/oauth/pkce/start") {
        const body = await readJsonBody<{ clientId?: string }>(req);
        const sessionId = crypto.randomUUID();
        const controller = new AbortController();

        let resolveAuthUrl!: (authorizeUrl: string) => void;
        let rejectAuthUrl!: (err: Error) => void;
        const authUrlReady = new Promise<string>((resolve, reject) => {
          resolveAuthUrl = resolve;
          rejectAuthUrl = reject;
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
        return;
      }

      if (method === "GET" && pathname.startsWith("/api/auth/oauth/pkce/wait/")) {
        const sessionId = decodeURIComponent(
          pathname.slice("/api/auth/oauth/pkce/wait/".length),
        );
        const session = pkceSessions.get(sessionId);
        if (!session) {
          sendError(res, 404, "OAuth PKCE session not found.");
          return;
        }
        try {
          const result = await session.promise;
          pkceSessions.delete(sessionId);
          sendJson(res, 200, result);
        } catch (err) {
          pkceSessions.delete(sessionId);
          sendError(res, 400, err);
        }
        return;
      }

      if (method === "POST" && pathname === "/api/auth/oauth/device/start") {
        const body = await readJsonBody<{ clientId?: string }>(req);
        sendJson(res, 200, await service.startDeviceFlow({ clientId: body.clientId }));
        return;
      }

      if (method === "GET" && pathname.startsWith("/api/auth/oauth/device/status/")) {
        const sessionId = decodeURIComponent(
          pathname.slice("/api/auth/oauth/device/status/".length),
        );
        sendJson(res, 200, service.pollDeviceFlow(sessionId));
        return;
      }

      if (method === "POST" && pathname.startsWith("/api/auth/oauth/device/cancel/")) {
        const sessionId = decodeURIComponent(
          pathname.slice("/api/auth/oauth/device/cancel/".length),
        );
        service.cancelDeviceFlow(sessionId);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === "POST" && pathname === "/api/auth/logout") {
        sendJson(res, 200, await service.logout());
        return;
      }

      // -----------------------------------------------------------------------
      // Upload & Deploy (NDJSON Streaming Progress)
      // -----------------------------------------------------------------------
      if (method === "POST" && pathname === "/api/upload") {
        const rawMetaHeader = req.headers["x-cfdrop-meta"];
        if (typeof rawMetaHeader !== "string" || !rawMetaHeader) {
          sendError(res, 400, "Missing X-cfdrop-Meta header.");
          return;
        }
        const meta = JSON.parse(decodeURIComponent(rawMetaHeader)) as {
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
        };

        const content = await readBuffer(req, MAX_UPLOAD_BYTES);

        res.writeHead(200, {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-store",
        });

        const writeFrame = (frame: unknown) => {
          res.write(`${JSON.stringify(frame)}\n`);
        };

        try {
          const result = await service.uploadBuffer(
            {
              ...meta,
              content,
            },
            (event: ProgressEvent) => writeFrame({ type: "progress", event }),
          );
          writeFrame({ type: "result", data: result });
        } catch (err) {
          writeFrame({
            type: "error",
            error: err instanceof Error ? err.message : String(err),
          });
        } finally {
          res.end();
        }
        return;
      }

      if (method === "POST" && pathname === "/api/deploy") {
        const body = await readJsonBody<{ workerName?: string; rotateAuthSecret?: boolean }>(req);
        res.writeHead(200, {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-store",
        });
        const writeFrame = (frame: unknown) => res.write(`${JSON.stringify(frame)}\n`);
        try {
          const result = await service.deployWorker(body, (event) =>
            writeFrame({ type: "progress", event }),
          );
          writeFrame({ type: "result", data: result });
        } catch (err) {
          writeFrame({
            type: "error",
            error: err instanceof Error ? err.message : String(err),
          });
        } finally {
          res.end();
        }
        return;
      }

      // -----------------------------------------------------------------------
      // History & Remote Hosted Files
      // -----------------------------------------------------------------------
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

      // Static built SPA assets
      if (method === "GET" || method === "HEAD") {
        const served = await tryServeStatic(staticDir, pathname, res);
        if (served) return;
      }

      sendError(res, 404, `Not found: ${method} ${pathname}`);
    } catch (err) {
      if (!res.headersSent) {
        sendError(res, 500, err);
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
  const host = process.env.CF_DROP_WEB_HOST || "127.0.0.1";
  const port = Number(process.env.CF_DROP_WEB_PORT || process.env.PORT || 4173);
  const server = createWebApiServer();
  server.listen(port, host, () => {
    console.log(`cfdrop Web App server listening at http://${host}:${port}`);
  });
}

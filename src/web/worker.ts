/**
 * Stateless Cloudflare Workers backend for hosting the CF Drop Web App (`@cfdrop/web`).
 *
 * Design:
 * - Serves the built React SPA (`src/web/dist`) via Cloudflare Workers Static Assets (`env.ASSETS`).
 * - Handles `/api/*` on the same origin to eliminate Cloudflare API CORS restrictions while
 *   keeping strict BYOA privacy: the Worker holds ZERO databases, KV, R2, or logs of user data.
 * - User credentials and preferences live exclusively in the user's browser (`localStorage`) and
 *   are passed per-request via `X-cfdrop-Account-Id`, `X-cfdrop-Api-Token`, and `X-cfdrop-Config`.
 */

import {
  CloudflareClient,
  getR2DashboardUrl,
  isR2NotEnabledError,
} from "../core/cloudflare-client.ts";
import { generateGatewayWorker } from "../core/worker-generator.ts";
import {
  APP_VERSION,
  DEFAULTS,
  KV_MAX_BLOB_BYTES,
  KV_PREFIX,
  buildPublicUrl,
  createFileMetadataRecord,
  isValidR2BucketName,
  isValidWorkerName,
  normalizeLocale,
  normalizeSlug,
  prepareUploadMetadata,
} from "../shared/index.ts";
import { BASE_SECURITY_HEADERS, buildContentSecurityPolicy } from "./security.ts";
import { absoluteUrls, robotsTxt, sitemapXml } from "./seo.ts";
import type {
  AppUploadResponse,
  DeployWorkerResponse,
  FileMetadata,
  HostedFilesResult,
  ProgressEvent,
  RuntimeInfo,
  StorageBackend,
  StorageMode,
  TrackerSummary,
  WorkerDiscoveryResult,
} from "../shared/index.ts";

export interface WebWorkerAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface WebWorkerEnv {
  ASSETS?: WebWorkerAssetsBinding;
  CF_OAUTH_CLIENT_ID?: string;
}

interface RequestConfig {
  accountId: string;
  apiToken: string;
  workerName: string;
  r2BucketName: string;
  kvNamespaceTitle: string;
  storageMode: StorageMode;
  defaultCache: string;
  defaultTrack: boolean;
  customDomain?: string;
  siteTitle: string;
  language: string;
}

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

const CF_OAUTH_CLIENT_ID = "bb129fa485d56e71cbb9cec02abfdf03";
const CF_OAUTH_ISSUER = "https://dash.cloudflare.com";
const CF_OAUTH_SCOPES = [
  "workers-scripts.edit",
  "workers-scripts.admin",
  "workers-kv-storage.write",
  "workers-r2-bucket-item.write",
  "workers-r2.write",
  "account-settings.read",
  "user-details.read",
  "offline_access",
];

interface DiscoveredOAuth {
  authorizationEndpoint: string;
  deviceAuthorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint: string;
  userinfoEndpoint?: string;
}

async function discoverCloudflareOAuth(fetchImpl: typeof fetch): Promise<DiscoveredOAuth> {
  const defaults: DiscoveredOAuth = {
    authorizationEndpoint: `${CF_OAUTH_ISSUER}/oauth2/auth`,
    deviceAuthorizationEndpoint: `${CF_OAUTH_ISSUER}/oauth2/device/auth`,
    tokenEndpoint: `${CF_OAUTH_ISSUER}/oauth2/token`,
    revocationEndpoint: `${CF_OAUTH_ISSUER}/oauth2/revoke`,
    userinfoEndpoint: `${CF_OAUTH_ISSUER}/oauth2/userinfo`,
  };
  try {
    const res = await fetchImpl(`${CF_OAUTH_ISSUER}/.well-known/openid-configuration`, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return defaults;
    const doc = (await res.json()) as Record<string, unknown>;
    return {
      authorizationEndpoint:
        typeof doc.authorization_endpoint === "string"
          ? doc.authorization_endpoint
          : defaults.authorizationEndpoint,
      deviceAuthorizationEndpoint:
        typeof doc.device_authorization_endpoint === "string"
          ? doc.device_authorization_endpoint
          : defaults.deviceAuthorizationEndpoint,
      tokenEndpoint:
        typeof doc.token_endpoint === "string" ? doc.token_endpoint : defaults.tokenEndpoint,
      revocationEndpoint:
        typeof doc.revocation_endpoint === "string"
          ? doc.revocation_endpoint
          : defaults.revocationEndpoint,
      userinfoEndpoint:
        typeof doc.userinfo_endpoint === "string"
          ? doc.userinfo_endpoint
          : defaults.userinfoEndpoint,
    };
  } catch {
    return defaults;
  }
}

function renderOAuthPopupCallbackHtml(payload: {
  code?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
}): string {
  const safeJson = JSON.stringify({ type: "cfdrop-oauth-callback", ...payload }).replace(
    /</g,
    "\\u003c",
  );
  const success = Boolean(payload.code && !payload.error);
  const title = success ? "Authentication Successful" : "Authentication Failed";
  const subtitle = success
    ? "You can close this window and return to CF Drop."
    : payload.errorDescription || payload.error || "Authorization failed.";
  const safeSub = subtitle
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>CF Drop — OAuth</title>
  <style>
    body { margin:0; min-height:100vh; display:grid; place-items:center; background:#090b10; color:#f1f5f9;
           font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",sans-serif; padding:24px; text-align:center; }
    .card { max-width:400px; background:#121722; border:1px solid rgba(148,163,184,0.16); border-radius:18px; padding:28px; }
    h1 { margin:0 0 8px; font-size:18px; }
    p { margin:0; font-size:13.5px; color:#94a3b8; }
  </style>
</head>
<body>
  <main class="card">
    <h1>${title}</h1>
    <p>${safeSub}</p>
  </main>
  <script>
    (function () {
      var msg = ${safeJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        }
      } catch (_) {}
    })();
  </script>
</body>
</html>`;
}

function jsonResponse(data: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...SECURITY_HEADERS,
    },
  });
}

function errorResponse(status: number, message: string): Response {
  return jsonResponse({ error: message }, status);
}

function isAllowedSameOrigin(request: Request): boolean {
  const secFetchSite = request.headers.get("Sec-Fetch-Site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }
  const origin = request.headers.get("Origin")?.trim();
  if (origin) {
    const expected = new URL(request.url).origin;
    if (origin !== expected) {
      return false;
    }
  }
  return true;
}

function generateRandomHex(bytes: number = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function parseRequestConfig(request: Request): RequestConfig {
  const accountId = request.headers.get("X-cfdrop-Account-Id")?.trim() ?? "";
  const apiToken = request.headers.get("X-cfdrop-Api-Token")?.trim() ?? "";
  let parsed: Record<string, unknown> = {};
  const rawCfg = request.headers.get("X-cfdrop-Config");
  if (rawCfg) {
    try {
      parsed = JSON.parse(decodeURIComponent(rawCfg)) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }

  const workerName =
    typeof parsed.workerName === "string" && isValidWorkerName(parsed.workerName.trim())
      ? parsed.workerName.trim()
      : DEFAULTS.WORKER_NAME;
  const r2BucketName =
    typeof parsed.r2BucketName === "string" && isValidR2BucketName(parsed.r2BucketName.trim())
      ? parsed.r2BucketName.trim()
      : DEFAULTS.R2_BUCKET_NAME;
  const kvNamespaceTitle =
    typeof parsed.kvNamespaceTitle === "string" && parsed.kvNamespaceTitle.trim()
      ? parsed.kvNamespaceTitle.trim()
      : DEFAULTS.KV_NAMESPACE_TITLE;
  const storageMode: StorageMode =
    parsed.storageMode === "r2" || parsed.storageMode === "kv" ? parsed.storageMode : "auto";
  const defaultCache =
    typeof parsed.defaultCache === "string" && parsed.defaultCache.trim()
      ? parsed.defaultCache.trim()
      : DEFAULTS.CACHE_CONTROL;
  const defaultTrack = Boolean(parsed.defaultTrack);
  const customDomain =
    typeof parsed.customDomain === "string" && parsed.customDomain.trim()
      ? parsed.customDomain.trim()
      : undefined;
  const siteTitle =
    typeof parsed.siteTitle === "string" && parsed.siteTitle.trim()
      ? parsed.siteTitle.trim()
      : DEFAULTS.SITE_TITLE;
  const language = normalizeLocale(
    typeof parsed.language === "string" ? parsed.language : undefined,
  );

  return {
    accountId,
    apiToken,
    workerName,
    r2BucketName,
    kvNamespaceTitle,
    storageMode,
    defaultCache,
    defaultTrack,
    customDomain,
    siteTitle,
    language,
  };
}

function createClient(cfg: RequestConfig, fetchImpl?: typeof fetch): CloudflareClient {
  if (!cfg.accountId || !cfg.apiToken) {
    throw new Error(
      "Cloudflare Account ID and API Token are required. Configure them in Account & Settings.",
    );
  }
  return new CloudflareClient({
    accountId: cfg.accountId,
    apiToken: cfg.apiToken,
    fetchImpl,
  });
}

async function resolveWorkerBaseUrl(
  client: CloudflareClient,
  workerName: string,
  customDomain?: string,
): Promise<string> {
  if (customDomain) {
    const clean = customDomain.replace(/\/+$/, "");
    return /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
  }
  const subdomain = await client.getWorkersSubdomain();
  return `https://${workerName}.${subdomain}.workers.dev`;
}

async function findKvNamespaceByTitle(
  client: CloudflareClient,
  title: string,
): Promise<{ id: string; title: string } | undefined> {
  const namespaces = await client.listKvNamespaces();
  return namespaces.find((ns) => ns.title === title);
}

async function deployStatelessWorker(
  client: CloudflareClient,
  cfg: RequestConfig,
  opts: { workerName?: string; rotateAuthSecret?: boolean; forceR2?: boolean },
  emit: (ev: ProgressEvent) => void,
): Promise<DeployWorkerResponse> {
  const workerName = opts.workerName?.trim() || cfg.workerName;
  if (!isValidWorkerName(workerName)) {
    throw new Error(`Invalid Worker name: "${workerName}"`);
  }

  emit({ step: "provision-kv", message: `Ensuring Workers KV namespace "${cfg.kvNamespaceTitle}"...` });
  const kv = await client.ensureKvNamespace(cfg.kvNamespaceTitle);

  let storageBackend: StorageBackend = "r2";
  let r2FallbackUsed = false;
  let boundR2Bucket: string | undefined = cfg.r2BucketName;

  if (cfg.storageMode === "kv") {
    storageBackend = "kv";
    boundR2Bucket = undefined;
  } else {
    emit({ step: "provision-r2", message: `Ensuring R2 bucket "${cfg.r2BucketName}"...` });
    try {
      await client.ensureR2Bucket(cfg.r2BucketName);
    } catch (err: unknown) {
      if (isR2NotEnabledError(err) && cfg.storageMode === "auto" && !opts.forceR2) {
        storageBackend = "kv";
        r2FallbackUsed = true;
        boundR2Bucket = undefined;
        emit({
          step: "provision-r2",
          message: "R2 is not enabled on this account — falling back to Workers KV storage (<= 25 MB).",
        });
      } else {
        throw err;
      }
    }
  }

  const alreadyExists = await client.workerExists(workerName);
  const needsSecret = !alreadyExists || Boolean(opts.rotateAuthSecret);
  const authSecret = needsSecret ? generateRandomHex(32) : undefined;

  emit({ step: "deploy-worker", message: `Deploying Worker "${workerName}"...` });
  const bundle = await generateGatewayWorker({
    kvNamespaceId: kv.id,
    r2BucketName: boundR2Bucket,
    authSecret,
    preserveExistingSecrets: !needsSecret,
    siteTitle: cfg.siteTitle,
    defaultLanguage: cfg.language,
  });

  await client.deployWorkerModule(workerName, bundle.jsModule, bundle.metadata);
  await client.enableWorkersDevSubdomain(workerName);
  const workerBaseUrl = await resolveWorkerBaseUrl(client, workerName, cfg.customDomain);

  return {
    workerName,
    workerBaseUrl,
    kvNamespaceId: kv.id,
    ...(boundR2Bucket ? { r2BucketName: boundR2Bucket } : {}),
    storageBackend,
    r2FallbackUsed,
  };
}

function streamNdjsonResponse<T>(
  work: (emit: (ev: ProgressEvent) => void) => Promise<T>,
): Response {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();

  const writeLine = async (payload: unknown) => {
    await writer.write(encoder.encode(`${JSON.stringify(payload)}\n`));
  };

  void (async () => {
    try {
      const data = await work((event) => {
        void writeLine({ type: "progress", event });
      });
      await writeLine({ type: "result", data });
    } catch (err: unknown) {
      await writeLine({
        type: "error",
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      await writer.close();
    }
  })();

  return new Response(readable, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      ...SECURITY_HEADERS,
    },
  });
}

/**
 * Finishes a static asset response: adds security headers to everything, and for HTML pages a
 * strict CSP plus the absolute URLs that crawlers need. The deployment's origin is only known
 * per request, so the pages are built with root-relative ones. (wrangler.jsonc runs the Worker
 * first for every request.)
 */
export async function withPageHeaders(response: Response, origin: string): Promise<Response> {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(BASE_SECURITY_HEADERS)) headers.set(name, value);
  // Keeps previews and the workers.dev copy of a custom domain out of search results.
  if (new URL(origin).hostname.endsWith(".workers.dev")) headers.set("X-Robots-Tag", "noindex");
  const isHtml = (response.headers.get("Content-Type") ?? "").includes("text/html");
  if (!response.body || !isHtml) {
    return new Response(response.body, { status: response.status, headers });
  }
  const html = absoluteUrls(await response.text(), origin);
  headers.delete("Content-Length");
  headers.set("Content-Security-Policy", await buildContentSecurityPolicy(html));
  headers.set("Cache-Control", "no-cache");
  return new Response(html, { status: response.status, headers });
}

/** robots.txt, the sitemap, and the built web app. */
async function servePage(request: Request, assets: WebWorkerAssetsBinding, url: URL): Promise<Response> {
  const text = (body: string, type: string) =>
    withPageHeaders(
      new Response(body, { headers: { "Content-Type": `${type}; charset=utf-8` } }),
      url.origin,
    );
  if (url.pathname === "/robots.txt") return text(robotsTxt(url.origin), "text/plain");
  if (url.pathname === "/sitemap.xml") return text(sitemapXml(url.origin), "application/xml");

  let response = await assets.fetch(request);
  const isFile = /\.[^/]+$/.test(url.pathname);
  if (response.status === 404 && request.method === "GET" && !isFile) {
    // Show the app, but tell search engines that this address does not exist.
    const home = await assets.fetch(new Request(new URL("/", url)));
    response = new Response(home.body, { status: 404, headers: home.headers });
  }
  return withPageHeaders(response, url.origin);
}

export function createHostedWebHandler(options: { fetchImpl?: typeof fetch } = {}) {
  const fetchImpl: typeof fetch =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  return async function handleRequest(request: Request, env: WebWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const method = request.method.toUpperCase();

    if (!pathname.startsWith("/api/")) {
      if (env.ASSETS) {
        return servePage(request, env.ASSETS, url);
      }
      return errorResponse(404, "Static assets binding is not configured.");
    }

    // OAuth redirect callback is a top-level navigation from dash.cloudflare.com,
    // so it runs before the same-origin API CSRF check (protected by OAuth `state` + origin postMessage).
    if (method === "GET" && pathname === "/api/auth/oauth/callback") {
      const html = renderOAuthPopupCallbackHtml({
        code: url.searchParams.get("code") ?? undefined,
        state: url.searchParams.get("state") ?? undefined,
        error: url.searchParams.get("error") ?? undefined,
        errorDescription: url.searchParams.get("error_description") ?? undefined,
      });
      return new Response(html, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
        },
      });
    }

    if (!isAllowedSameOrigin(request)) {
      return errorResponse(403, "Cross-origin requests to /api/* are forbidden.");
    }

    try {
      if (method === "GET" && pathname === "/api/runtime") {
        const info: RuntimeInfo = {
          platform: "web",
          os: "browser",
          version: APP_VERSION,
          supportsOpenWith: false,
          supportsNativeFilePicker: false,
          hosted: true,
        };
        return jsonResponse(info);
      }

      if (method === "GET" && pathname === "/api/auth/oauth/pkce/config") {
        const netFetch = fetchImpl;
        const requestedClientId = url.searchParams.get("clientId")?.trim();
        const clientId = requestedClientId || env.CF_OAUTH_CLIENT_ID?.trim() || CF_OAUTH_CLIENT_ID;
        const endpoints = await discoverCloudflareOAuth(netFetch);
        return jsonResponse({
          clientId,
          authorizationEndpoint: endpoints.authorizationEndpoint,
          redirectUri: `${url.origin}/api/auth/oauth/callback`,
          scopes: CF_OAUTH_SCOPES,
        });
      }

      if (method === "POST" && pathname === "/api/auth/oauth/exchange") {
        const netFetch = fetchImpl;
        const body = (await request.json().catch(() => ({}))) as {
          code?: string;
          codeVerifier?: string;
          redirectUri?: string;
          clientId?: string;
        };
        if (!body.code || !body.codeVerifier) {
          return errorResponse(400, "Missing authorization code or PKCE codeVerifier.");
        }
        const clientId =
          body.clientId?.trim() || env.CF_OAUTH_CLIENT_ID?.trim() || CF_OAUTH_CLIENT_ID;
        const redirectUri = body.redirectUri?.trim() || `${url.origin}/api/auth/oauth/callback`;
        const endpoints = await discoverCloudflareOAuth(netFetch);
        const form = new URLSearchParams({
          grant_type: "authorization_code",
          code: body.code,
          redirect_uri: redirectUri,
          client_id: clientId,
          code_verifier: body.codeVerifier,
        });
        const res = await netFetch(endpoints.tokenEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: form.toString(),
        });
        const raw = (await res.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
          error?: string;
          error_description?: string;
        };
        if (!res.ok || !raw.access_token) {
          return errorResponse(
            400,
            raw.error_description || raw.error || `OAuth token exchange failed (${res.status})`,
          );
        }
        const expiresAt = raw.expires_in
          ? new Date(Date.now() + raw.expires_in * 1000).toISOString()
          : undefined;
        let userEmail: string | undefined;
        if (endpoints.userinfoEndpoint) {
          try {
            const uRes = await netFetch(endpoints.userinfoEndpoint, {
              headers: {
                Authorization: `Bearer ${raw.access_token}`,
                Accept: "application/json",
              },
            });
            if (uRes.ok) {
              const u = (await uRes.json()) as { email?: string };
              if (typeof u.email === "string" && u.email) userEmail = u.email;
            }
          } catch {
            // Optional
          }
        }
        const accounts = await CloudflareClient.listAccountsWithToken(raw.access_token, {
          fetchImpl,
        }).catch(() => []);
        return jsonResponse({
          tokens: {
            accessToken: raw.access_token,
            ...(raw.refresh_token ? { refreshToken: raw.refresh_token } : {}),
            ...(expiresAt ? { expiresAt } : {}),
            ...(userEmail ? { userEmail } : {}),
            clientId,
          },
          accounts,
        });
      }

      if (method === "POST" && pathname === "/api/auth/oauth/device/start") {
        const netFetch = fetchImpl;
        const body = (await request.json().catch(() => ({}))) as { clientId?: string };
        const clientId = body.clientId?.trim() || CF_OAUTH_CLIENT_ID;
        const endpoints = await discoverCloudflareOAuth(netFetch);
        const form = new URLSearchParams({
          client_id: clientId,
          scope: CF_OAUTH_SCOPES.join(" "),
        });
        const res = await netFetch(endpoints.deviceAuthorizationEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: form.toString(),
        });
        const data = (await res.json()) as {
          device_code?: string;
          user_code?: string;
          verification_uri?: string;
          verification_uri_complete?: string;
          expires_in?: number;
          interval?: number;
          error?: string;
          error_description?: string;
        };
        if (!res.ok || data.error || !data.device_code || !data.user_code) {
          return errorResponse(
            400,
            data.error_description || data.error || `OAuth device authorization failed (${res.status})`,
          );
        }
        return jsonResponse({
          sessionId: data.device_code,
          userCode: data.user_code,
          verificationUri: data.verification_uri || `${CF_OAUTH_ISSUER}/oauth2/device`,
          ...(data.verification_uri_complete
            ? { verificationUriComplete: data.verification_uri_complete }
            : {}),
          expiresIn: data.expires_in ?? 600,
          interval: data.interval ?? 5,
          clientId,
        });
      }

      if (method === "POST" && pathname === "/api/auth/oauth/device/poll") {
        const netFetch = fetchImpl;
        const body = (await request.json().catch(() => ({}))) as {
          deviceCode?: string;
          clientId?: string;
        };
        if (!body.deviceCode) {
          return errorResponse(400, "Missing deviceCode.");
        }
        const clientId = body.clientId?.trim() || CF_OAUTH_CLIENT_ID;
        const endpoints = await discoverCloudflareOAuth(netFetch);
        const form = new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code: body.deviceCode,
          client_id: clientId,
        });
        const res = await netFetch(endpoints.tokenEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: form.toString(),
        });
        const raw = (await res.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
          error?: string;
          error_description?: string;
        };
        if (res.ok && raw.access_token) {
          const expiresAt = raw.expires_in
            ? new Date(Date.now() + raw.expires_in * 1000).toISOString()
            : undefined;
          let userEmail: string | undefined;
          if (endpoints.userinfoEndpoint) {
            try {
              const uRes = await netFetch(endpoints.userinfoEndpoint, {
                headers: {
                  Authorization: `Bearer ${raw.access_token}`,
                  Accept: "application/json",
                },
              });
              if (uRes.ok) {
                const u = (await uRes.json()) as { email?: string };
                if (typeof u.email === "string" && u.email) userEmail = u.email;
              }
            } catch {
              // Optional
            }
          }
          const accounts = await CloudflareClient.listAccountsWithToken(raw.access_token, {
            fetchImpl,
          }).catch(() => []);
          return jsonResponse({
            status: "completed",
            tokens: {
              accessToken: raw.access_token,
              ...(raw.refresh_token ? { refreshToken: raw.refresh_token } : {}),
              ...(expiresAt ? { expiresAt } : {}),
              ...(userEmail ? { userEmail } : {}),
              clientId,
            },
            accounts,
          });
        }
        if (raw.error === "authorization_pending" || raw.error === "slow_down") {
          return jsonResponse({ status: "pending" });
        }
        if (raw.error === "expired_token") {
          return jsonResponse({
            status: "error",
            error: "Device authorization code expired. Please sign in again.",
          });
        }
        if (raw.error === "access_denied") {
          return jsonResponse({
            status: "error",
            error: "OAuth authorization was denied.",
          });
        }
        return jsonResponse({
          status: "error",
          error: raw.error_description || raw.error || `OAuth polling failed (${res.status})`,
        });
      }

      if (method === "POST" && pathname === "/api/auth/oauth/refresh") {
        const netFetch = fetchImpl;
        const body = (await request.json().catch(() => ({}))) as {
          refreshToken?: string;
          clientId?: string;
        };
        if (!body.refreshToken) {
          return errorResponse(400, "Missing refreshToken.");
        }
        const clientId = body.clientId?.trim() || CF_OAUTH_CLIENT_ID;
        const endpoints = await discoverCloudflareOAuth(netFetch);
        const form = new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: body.refreshToken,
          client_id: clientId,
        });
        const res = await netFetch(endpoints.tokenEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: form.toString(),
        });
        const raw = (await res.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
          error?: string;
          error_description?: string;
        };
        if (!res.ok || !raw.access_token) {
          return errorResponse(
            401,
            raw.error_description || raw.error || "OAuth token refresh failed. Please sign in again.",
          );
        }
        return jsonResponse({
          accessToken: raw.access_token,
          refreshToken: raw.refresh_token || body.refreshToken,
          ...(raw.expires_in
            ? { expiresAt: new Date(Date.now() + raw.expires_in * 1000).toISOString() }
            : {}),
        });
      }

      if (method === "POST" && pathname === "/api/auth/oauth/revoke") {
        const netFetch = fetchImpl;
        const body = (await request.json().catch(() => ({}))) as {
          token?: string;
          clientId?: string;
        };
        if (body.token) {
          const endpoints = await discoverCloudflareOAuth(netFetch);
          const form = new URLSearchParams({
            token: body.token,
            client_id: body.clientId?.trim() || CF_OAUTH_CLIENT_ID,
          });
          await netFetch(endpoints.revocationEndpoint, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: form.toString(),
          }).catch(() => {});
        }
        return jsonResponse({ ok: true });
      }

      const cfg = parseRequestConfig(request);

      if (method === "GET" && pathname === "/api/accounts") {
        if (!cfg.apiToken) {
          return errorResponse(400, "Cloudflare API Token is required.");
        }
        const accounts = await CloudflareClient.listAccountsWithToken(cfg.apiToken, {
          fetchImpl,
        });
        return jsonResponse(accounts);
      }

      if (method === "POST" && pathname === "/api/connection/verify") {
        const client = createClient(cfg, fetchImpl);
        const diag = await client.verifyConnection();
        return jsonResponse(diag);
      }

      if (method === "GET" && pathname === "/api/workers") {
        const client = createClient(cfg, fetchImpl);
        const [scripts, subdomain] = await Promise.all([
          client.listWorkerScripts(),
          client.getWorkersSubdomain().catch(() => undefined),
        ]);
        const seen = new Set<string>();
        const workers: WorkerDiscoveryResult["workers"] = [];
        for (const s of scripts) {
          seen.add(s.id);
          workers.push({
            name: s.id,
            modifiedOn: s.modified_on,
            isConfiguredDefault: s.id === cfg.workerName,
          });
        }
        if (!seen.has(cfg.workerName)) {
          workers.unshift({
            name: cfg.workerName,
            isConfiguredDefault: true,
          });
        }
        const result: WorkerDiscoveryResult = {
          workers,
          subdomain,
          customDomain: cfg.customDomain,
        };
        return jsonResponse(result);
      }

      if (method === "POST" && pathname === "/api/deploy") {
        const client = createClient(cfg, fetchImpl);
        const body = (await request.json().catch(() => ({}))) as {
          workerName?: string;
          rotateAuthSecret?: boolean;
        };
        return streamNdjsonResponse((emit) =>
          deployStatelessWorker(
            client,
            cfg,
            {
              workerName: body.workerName,
              rotateAuthSecret: body.rotateAuthSecret,
            },
            emit,
          ),
        );
      }

      if (method === "POST" && pathname === "/api/upload") {
        const client = createClient(cfg, fetchImpl);
        const rawMeta = request.headers.get("X-cfdrop-Meta");
        if (!rawMeta) {
          return errorResponse(400, "Missing X-cfdrop-Meta header.");
        }
        const metaReq = JSON.parse(decodeURIComponent(rawMeta)) as {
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
        const content = new Uint8Array(await request.arrayBuffer());
        const effectiveCfg: RequestConfig = {
          ...cfg,
          ...(metaReq.workerName && isValidWorkerName(metaReq.workerName.trim())
            ? { workerName: metaReq.workerName.trim() }
            : {}),
          ...(metaReq.storage ? { storageMode: metaReq.storage } : {}),
        };

        return streamNdjsonResponse(async (emit): Promise<AppUploadResponse> => {
          emit({ step: "resolve-resources", message: "Preparing file metadata..." });
          const prepared = await prepareUploadMetadata({
            fileName: metaReq.fileName || "file",
            size: content.byteLength,
            contentType: metaReq.contentType,
            slug: metaReq.slug,
            cache: metaReq.cache,
            expires: metaReq.expires,
            password: metaReq.password,
            track: metaReq.track,
            defaultCache: effectiveCfg.defaultCache,
            defaultTrack: effectiveCfg.defaultTrack,
          });

          const workerExists = await client.workerExists(effectiveCfg.workerName);
          let gatewayDeployed = false;
          let kvNamespaceId: string;
          let storageBackend: StorageBackend = effectiveCfg.storageMode === "kv" ? "kv" : "r2";
          let r2FallbackUsed = false;
          let workerBaseUrl: string;

          if (!workerExists || metaReq.forceDeploy) {
            const dep = await deployStatelessWorker(
              client,
              effectiveCfg,
              { workerName: effectiveCfg.workerName },
              emit,
            );
            gatewayDeployed = true;
            kvNamespaceId = dep.kvNamespaceId;
            storageBackend = dep.storageBackend;
            r2FallbackUsed = dep.r2FallbackUsed;
            workerBaseUrl = dep.workerBaseUrl;
          } else {
            emit({ step: "provision-kv", message: `Resolving KV namespace "${effectiveCfg.kvNamespaceTitle}"...` });
            const kv = await client.ensureKvNamespace(effectiveCfg.kvNamespaceTitle);
            kvNamespaceId = kv.id;

            if (storageBackend === "r2") {
              try {
                await client.ensureR2Bucket(effectiveCfg.r2BucketName);
              } catch (err: unknown) {
                if (isR2NotEnabledError(err) && effectiveCfg.storageMode === "auto") {
                  storageBackend = "kv";
                  r2FallbackUsed = true;
                } else {
                  throw err;
                }
              }
            }
            workerBaseUrl = await resolveWorkerBaseUrl(
              client,
              effectiveCfg.workerName,
              effectiveCfg.customDomain,
            );
          }

          if (storageBackend === "kv" && content.byteLength > KV_MAX_BLOB_BYTES) {
            throw new Error(
              `File exceeds the 25 MB Workers KV limit. Enable R2 in your Cloudflare Dashboard: ${getR2DashboardUrl(effectiveCfg.accountId)}`,
            );
          }

          const metadata = createFileMetadataRecord(prepared, {
            fileName: metaReq.fileName || "file",
            size: content.byteLength,
            storageBackend,
          });

          if (storageBackend === "r2") {
            emit({ step: "upload-r2", message: `Uploading "${metadata.fileName}" to Cloudflare R2...` });
            await client.putR2Object(
              effectiveCfg.r2BucketName,
              metadata.r2Key,
              content,
              metadata.contentType,
            );
          } else {
            emit({ step: "upload-r2", message: `Uploading "${metadata.fileName}" to Workers KV...` });
            await client.putKvBinary(kvNamespaceId, metadata.kvBlobKey!, content);
          }

          emit({ step: "write-metadata", message: `Writing metadata for "${metadata.slug}"...` });
          await client.putKvValue(
            kvNamespaceId,
            `${KV_PREFIX.META}${metadata.slug}`,
            JSON.stringify(metadata),
          );

          const publicUrl = buildPublicUrl(workerBaseUrl, metadata.slug);
          const historyEntry = {
            id: `${Date.now()}-${metadata.slug}`,
            slug: metadata.slug,
            publicUrl,
            workerName: effectiveCfg.workerName,
            fileName: metadata.fileName,
            contentType: metadata.contentType,
            size: metadata.size,
            storageBackend,
            cacheControl: metadata.cacheControl,
            effectiveCacheControl: prepared.effectiveCacheControl,
            ...(metadata.expiresAt ? { expiresAt: metadata.expiresAt } : {}),
            passwordProtected: Boolean(metadata.passwordHash),
            trackingEnabled: metadata.trackingEnabled,
            uploadedAt: metadata.createdAt,
          };

          return {
            publicUrl,
            workerBaseUrl,
            metadata,
            effectiveCacheControl: prepared.effectiveCacheControl,
            gatewayDeployed,
            storageBackend,
            r2FallbackUsed,
            historyEntry,
          };
        });
      }

      if (method === "GET" && pathname === "/api/files") {
        const client = createClient(cfg, fetchImpl);
        const targetWorker = url.searchParams.get("worker")?.trim() || cfg.workerName;
        const kv = await findKvNamespaceByTitle(client, cfg.kvNamespaceTitle);
        const workerBaseUrl = await resolveWorkerBaseUrl(client, targetWorker, cfg.customDomain);
        if (!kv) {
          const empty: HostedFilesResult = {
            files: [],
            workerBaseUrl,
            workerName: targetWorker,
          };
          return jsonResponse(empty);
        }

        const keys = await client.listKvKeys(kv.id, KV_PREFIX.META);
        const files: FileMetadata[] = [];
        for (const k of keys) {
          const raw = await client.getKvValue(kv.id, k.name);
          if (!raw) continue;
          try {
            files.push(JSON.parse(raw) as FileMetadata);
          } catch {
            // Skip malformed KV records
          }
        }
        files.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const res: HostedFilesResult = {
          files,
          workerBaseUrl,
          workerName: targetWorker,
        };
        return jsonResponse(res);
      }

      if (method === "GET" && pathname === "/api/files/stats") {
        const slugParam = url.searchParams.get("slug");
        if (!slugParam) {
          return errorResponse(400, "Missing slug query parameter.");
        }
        const slug = normalizeSlug(slugParam);
        const client = createClient(cfg, fetchImpl);
        const kv = await findKvNamespaceByTitle(client, cfg.kvNamespaceTitle);
        if (!kv) {
          return jsonResponse(null);
        }
        const raw = await client.getKvValue(kv.id, `${KV_PREFIX.TRACK_SUMMARY}${slug}`);
        const summary = raw ? (JSON.parse(raw) as TrackerSummary) : null;
        return jsonResponse(summary);
      }

      if (method === "DELETE" && pathname === "/api/files") {
        const slugParam = url.searchParams.get("slug");
        if (!slugParam) {
          return errorResponse(400, "Missing slug query parameter.");
        }
        const slug = normalizeSlug(slugParam);
        const client = createClient(cfg, fetchImpl);
        const kv = await findKvNamespaceByTitle(client, cfg.kvNamespaceTitle);
        if (!kv) {
          return jsonResponse({ deleted: false, slug });
        }

        const raw = await client.getKvValue(kv.id, `${KV_PREFIX.META}${slug}`);
        if (!raw) {
          return jsonResponse({ deleted: false, slug });
        }

        const meta = JSON.parse(raw) as FileMetadata;
        if (meta.storage === "kv" && meta.kvBlobKey) {
          await client.deleteKvValue(kv.id, meta.kvBlobKey);
        } else if (meta.r2Key) {
          try {
            await client.deleteR2Object(cfg.r2BucketName, meta.r2Key);
          } catch (err: unknown) {
            if (!isR2NotEnabledError(err)) throw err;
          }
        }
        await client.deleteKvValue(kv.id, `${KV_PREFIX.META}${slug}`);
        await client.deleteKvValue(kv.id, `${KV_PREFIX.TRACK_SUMMARY}${slug}`);
        const eventKeys = await client.listKvKeys(kv.id, `${KV_PREFIX.TRACK_EVENT}${slug}:`);
        for (const evKey of eventKeys) {
          await client.deleteKvValue(kv.id, evKey.name);
        }
        return jsonResponse({ deleted: true, slug });
      }

      return errorResponse(404, `Not found: ${method} ${pathname}`);
    } catch (err: unknown) {
      return errorResponse(400, err instanceof Error ? err.message : String(err));
    }
  };
}

export default {
  fetch: createHostedWebHandler(),
};

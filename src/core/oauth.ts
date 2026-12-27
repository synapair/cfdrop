/**
 * Cloudflare OAuth 2.0 Core Module (Zero External Dependencies).
 *
 * Implements:
 * 1. OIDC Discovery (`/.well-known/openid-configuration`) with Cloudflare defaults
 * 2. Authorization Code Flow with PKCE (RFC 7636) + temporary local 127.0.0.1 callback server
 * 3. The same flow with a pasted code, for SSH / VM / container environments without a browser
 * 4. Automatic silent Refresh Token rotation & secure local token persistence (`chmod 0600`)
 * 5. Token revocation on logout
 */

import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { bytesToBase64Url } from "../shared/crypto.ts";
import { CLI_STATE_PREFIX, HOSTED_OAUTH_CALLBACK_URL } from "../shared/oauth.ts";
import type { OAuthTokenSet } from "../shared/types.ts";

export const CF_OAUTH_DEFAULTS = {
  CLIENT_ID: "bb129fa485d56e71cbb9cec02abfdf03",
  ISSUER_URL: "https://dash.cloudflare.com",
  REDIRECT_URI: "http://127.0.0.1:8976/oauth/callback",
  /** The web app's callback page, which shows the code to paste into the CLI. */
  HOSTED_REDIRECT_URI: HOSTED_OAUTH_CALLBACK_URL,
  SCOPES: [
    // NOTE: The bundled OAuth client is only allowed to request `workers-scripts.edit`.
    // Requesting `workers-scripts.write` fails with `invalid_scope` on dash.cloudflare.com.
    "workers-scripts.edit",
    // `workers-scripts.edit` alone cannot create a brand-new Worker script (HTTP 403 on first deploy).
    "workers-scripts.admin",
    "workers-kv-storage.write",
    "workers-r2-bucket-item.write",
    "workers-r2.write",
    "account-settings.read",
    "user-details.read",
    "offline_access",
  ] as string[],
  /** Refresh access tokens 60 seconds before expiry. */
  REFRESH_BUFFER_MS: 60_000,
} as const;

export interface OAuthEndpoints {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint: string;
  userinfoEndpoint?: string;
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
}

export interface OAuthLoginCommonOptions {
  clientId: string;
  clientSecret?: string;
  scopes?: string[];
  issuerUrl?: string;
  fetchImpl?: typeof fetch;
  /** Optional timeout in milliseconds (default: 180_000 = 3 min). */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface BrowserPkceLoginOptions extends OAuthLoginCommonOptions {
  /** Local redirect URI (default: http://127.0.0.1:8976/oauth/callback). Port 0 uses an ephemeral port. */
  redirectUri?: string;
  /** Invoked once the local callback server is listening and the auth URL is ready to open. */
  onAuthUrl?: (info: { authorizeUrl: string; redirectUri: string }) => void | Promise<void>;
}

export interface PastedCodeLoginOptions extends OAuthLoginCommonOptions {
  /** Used with a custom OAuth client; the bundled one uses `HOSTED_REDIRECT_URI`. */
  redirectUri?: string;
  /** Shows the URL and returns what the user pasted. */
  readCode: (prompt: {
    authorizeUrl: string;
    /** True: the page shows a code. False: the user has to copy the address of a failed page. */
    showsCode: boolean;
    isValid: (input: string) => boolean;
  }) => Promise<string>;
}

interface RawTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

const textEncoder = new TextEncoder();

// ---------------------------------------------------------------------------
// Token Store Helpers (chmod 0600 in user config directory)
// ---------------------------------------------------------------------------

export function getOAuthTokenPath(env: NodeJS.ProcessEnv = process.env): string {
  const xdgConfigHome = env.XDG_CONFIG_HOME?.trim();
  const baseDir = xdgConfigHome || join(homedir(), ".config");
  return join(baseDir, "cfdrop", "oauth-tokens.json");
}

export async function loadOAuthTokens(filePath: string): Promise<OAuthTokenSet | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<OAuthTokenSet>;
    if (!parsed || typeof parsed.accessToken !== "string" || !parsed.accessToken) {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      ...(parsed.refreshToken ? { refreshToken: parsed.refreshToken } : {}),
      ...(parsed.expiresAt ? { expiresAt: parsed.expiresAt } : {}),
      ...(parsed.scope ? { scope: parsed.scope } : {}),
      ...(parsed.tokenType ? { tokenType: parsed.tokenType } : {}),
      ...(parsed.userEmail ? { userEmail: parsed.userEmail } : {}),
      clientId: parsed.clientId ?? "",
      issuerUrl: parsed.issuerUrl ?? CF_OAUTH_DEFAULTS.ISSUER_URL,
      obtainedAt: parsed.obtainedAt ?? new Date().toISOString(),
    };
  } catch (err: unknown) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return null;
    }
    return null;
  }
}

export async function saveOAuthTokens(
  filePath: string,
  tokens: OAuthTokenSet,
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(tokens, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
}

export async function deleteOAuthTokens(filePath: string): Promise<boolean> {
  try {
    await unlink(filePath);
    return true;
  } catch (err: unknown) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return false;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// PKCE & Discovery Helpers
// ---------------------------------------------------------------------------

/**
 * Generate RFC 7636 PKCE verifier and S256 challenge using Web Crypto API.
 */
export async function generatePkcePair(): Promise<PkcePair> {
  const randomBytes = new Uint8Array(48);
  crypto.getRandomValues(randomBytes);
  const codeVerifier = bytesToBase64Url(randomBytes);
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(codeVerifier));
  const codeChallenge = bytesToBase64Url(new Uint8Array(digest));
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: "S256",
  };
}

function generateState(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

/**
 * Discover OAuth 2.0 endpoints via OIDC `.well-known/openid-configuration`,
 * falling back cleanly to Cloudflare's canonical endpoints if discovery is unavailable.
 */
export async function discoverOAuthEndpoints(
  issuerUrl: string = CF_OAUTH_DEFAULTS.ISSUER_URL,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<OAuthEndpoints> {
  const base = issuerUrl.replace(/\/+$/, "");
  const fallback: OAuthEndpoints = {
    authorizationEndpoint: `${base}/oauth2/auth`,
    tokenEndpoint: `${base}/oauth2/token`,
    revocationEndpoint: `${base}/oauth2/revoke`,
    userinfoEndpoint: `${base}/oauth2/userinfo`,
  };

  try {
    const res = await fetchImpl(`${base}/.well-known/openid-configuration`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return fallback;
    const doc = (await res.json()) as Record<string, unknown>;
    return {
      authorizationEndpoint:
        typeof doc.authorization_endpoint === "string"
          ? doc.authorization_endpoint
          : fallback.authorizationEndpoint,
      tokenEndpoint:
        typeof doc.token_endpoint === "string" ? doc.token_endpoint : fallback.tokenEndpoint,
      revocationEndpoint:
        typeof doc.revocation_endpoint === "string"
          ? doc.revocation_endpoint
          : fallback.revocationEndpoint,
      userinfoEndpoint:
        typeof doc.userinfo_endpoint === "string"
          ? doc.userinfo_endpoint
          : fallback.userinfoEndpoint,
    };
  } catch {
    return fallback;
  }
}

function buildTokenSet(
  raw: RawTokenResponse,
  clientId: string,
  issuerUrl: string,
  previousRefreshToken?: string,
): OAuthTokenSet {
  if (!raw.access_token) {
    throw new Error(
      `OAuth token exchange failed: ${raw.error_description || raw.error || "Missing access_token"}`,
    );
  }
  const now = Date.now();
  const expiresAt =
    typeof raw.expires_in === "number" && raw.expires_in > 0
      ? new Date(now + raw.expires_in * 1000).toISOString()
      : undefined;

  return {
    accessToken: raw.access_token,
    ...(raw.refresh_token || previousRefreshToken
      ? { refreshToken: raw.refresh_token ?? previousRefreshToken }
      : {}),
    ...(expiresAt ? { expiresAt } : {}),
    ...(raw.scope ? { scope: raw.scope } : {}),
    tokenType: raw.token_type ?? "Bearer",
    clientId,
    issuerUrl: issuerUrl.replace(/\/+$/, ""),
    obtainedAt: new Date(now).toISOString(),
  };
}

async function fetchUserEmailIfAvailable(
  userinfoEndpoint: string | undefined,
  accessToken: string,
  fetchImpl: typeof fetch,
): Promise<string | undefined> {
  if (userinfoEndpoint) {
    try {
      const res = await fetchImpl(userinfoEndpoint, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      });
      if (res.ok) {
        const data = (await res.json()) as { email?: unknown; preferred_username?: unknown };
        if (typeof data.email === "string" && data.email) return data.email;
        if (typeof data.preferred_username === "string" && data.preferred_username) {
          return data.preferred_username;
        }
      }
    } catch {
      // Fall through to Cloudflare /user endpoint
    }
  }

  // Fallback to Cloudflare REST API `/user` (covered by `user-details.read` scope)
  try {
    const res = await fetchImpl("https://api.cloudflare.com/client/v4/user", {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { result?: { email?: unknown } };
    if (typeof data.result?.email === "string" && data.result.email) {
      return data.result.email;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function callbackHtml(success: boolean, message: string): string {
  const accent = success ? "#00a37a" : "#d93636";
  const heading = success ? "Authentication Successful" : "Authentication Failed";
  const safeMsg = message
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>CF Drop — Cloudflare OAuth</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg-canvas: #ffffff;
      --bg-surface: #ffffff;
      --border-subtle: #e6e9f2;
      --text-primary: #0e1330;
      --text-secondary: #525b7a;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg-canvas: #0f1220;
        --bg-surface: #161a2b;
        --border-subtle: #292f47;
        --text-primary: #eceef5;
        --text-secondary: #a8aec3;
      }
    }
    * { box-sizing: border-box; }
    body { margin:0; min-height:100vh; display:flex; flex-direction:column; align-items:center; justify-content:center;
           background:var(--bg-canvas); color:var(--text-primary);
           font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif; padding:24px; -webkit-font-smoothing:antialiased; }
    .brand { display:flex; align-items:center; gap:10px; margin-bottom:24px; font-weight:700; font-size:17px; letter-spacing:-0.01em; }
    .card { max-width:420px; width:100%; background:var(--bg-surface); border:1px solid var(--border-subtle); border-radius:14px;
            padding:32px 28px; text-align:center; }
    .dot { width:48px; height:48px; border-radius:50%; background:${accent}14; border:1px solid ${accent}59;
           color:${accent}; display:grid; place-items:center; font-size:1.4rem; font-weight:700; margin:0 auto 18px; }
    h1 { margin:0 0 10px; font-size:22px; font-weight:800; letter-spacing:-0.03em; color:var(--text-primary); }
    p { margin:0; font-size:15px; color:var(--text-secondary); line-height:1.6; }
  </style>
</head>
<body>
  <div class="brand">
    <svg width="24" height="24" viewBox="0 0 1024 1024" aria-hidden="true"><path fill="#f47d20" fill-rule="evenodd" d="M241.5,769.04h511.43c87.58.27,158.8-70.52,159.07-158.1.26-87-69.61-157.96-156.59-159.05,4.38-104.28-76.6-192.37-180.88-196.75-83.93-3.53-160.12,48.77-186.99,128.36-63.31-20.07-130.91,14.97-150.98,78.29-4.98,15.69-6.68,32.24-5,48.62-71.32,5.5-124.67,67.77-119.17,139.08,5.2,67.46,61.45,119.54,129.11,119.55ZM511.09,414.86c34.36,50.22,92.51,130.83,92.51,183.69s-41.42,92.51-92.51,92.51-92.51-41.42-92.51-92.51,58.15-133.48,92.51-183.69Z"/></svg>
    <span>CF Drop</span>
  </div>
  <main class="card">
    <div class="dot">${success ? "✓" : "!"}</div>
    <h1>${heading}</h1>
    <p>${safeMsg}</p>
  </main>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Authorization Code + PKCE, shared by both flows
// ---------------------------------------------------------------------------

async function createAuthorizationRequest(options: OAuthLoginCommonOptions, state: string) {
  const clientId = options.clientId?.trim();
  if (!clientId) {
    throw new Error("OAuth clientId is required.");
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const issuerUrl = (options.issuerUrl ?? CF_OAUTH_DEFAULTS.ISSUER_URL).replace(/\/+$/, "");
  const scopes = options.scopes?.length ? options.scopes : CF_OAUTH_DEFAULTS.SCOPES;
  const endpoints = await discoverOAuthEndpoints(issuerUrl, fetchImpl);
  const pkce = await generatePkcePair();

  return {
    state,

    authorizeUrl(redirectUri: string): string {
      const url = new URL(endpoints.authorizationEndpoint);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("scope", scopes.join(" "));
      url.searchParams.set("state", state);
      url.searchParams.set("code_challenge", pkce.codeChallenge);
      url.searchParams.set("code_challenge_method", pkce.codeChallengeMethod);
      return url.toString();
    },

    async exchange(code: string, redirectUri: string): Promise<OAuthTokenSet> {
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        code,
        redirect_uri: redirectUri,
        code_verifier: pkce.codeVerifier,
      });
      if (options.clientSecret) {
        form.set("client_secret", options.clientSecret);
      }
      const res = await fetchImpl(endpoints.tokenEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form.toString(),
      });
      const raw = (await res.json()) as RawTokenResponse;
      if (!res.ok || raw.error) {
        throw new Error(raw.error_description || raw.error || `HTTP ${res.status}`);
      }
      const tokenSet = buildTokenSet(raw, clientId, issuerUrl);
      const userEmail = await fetchUserEmailIfAvailable(
        endpoints.userinfoEndpoint,
        tokenSet.accessToken,
        fetchImpl,
      );
      if (userEmail) {
        tokenSet.userEmail = userEmail;
      }
      return tokenSet;
    },
  };
}

// ---------------------------------------------------------------------------
// Flow 1: Browser Authorization Code + PKCE (RFC 7636)
// ---------------------------------------------------------------------------

/**
 * Perform OAuth 2.0 Authorization Code Flow with PKCE using a local 127.0.0.1 callback server.
 */
export async function loginWithBrowserPkce(
  options: BrowserPkceLoginOptions,
): Promise<OAuthTokenSet> {
  const timeoutMs = options.timeoutMs ?? 180_000;
  const request = await createAuthorizationRequest(options, generateState());

  const parsedRedirect = new URL(options.redirectUri ?? CF_OAUTH_DEFAULTS.REDIRECT_URI);
  const bindHost = parsedRedirect.hostname === "localhost" ? "127.0.0.1" : parsedRedirect.hostname;
  const requestedPort = parsedRedirect.port ? Number(parsedRedirect.port) : 80;
  const callbackPath = parsedRedirect.pathname || "/oauth/callback";

  return new Promise<OAuthTokenSet>((resolve, reject) => {
    let settled = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

    const server = createServer(async (req, res) => {
      if (settled) {
        res.writeHead(410, { "Content-Type": "text/plain" });
        res.end("Session already completed.");
        return;
      }

      const reqUrl = new URL(req.url ?? "/", `http://${bindHost}`);
      if (reqUrl.pathname !== callbackPath) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not Found");
        return;
      }

      const errorParam = reqUrl.searchParams.get("error");
      const errorDesc = reqUrl.searchParams.get("error_description");
      const code = reqUrl.searchParams.get("code");
      const state = reqUrl.searchParams.get("state");

      if (errorParam) {
        const msg = errorDesc || errorParam;
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(callbackHtml(false, msg));
        finishWithError(new Error(`OAuth authorization denied: ${msg}`));
        return;
      }

      if (!state || state !== request.state) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(callbackHtml(false, "State verification failed (possible CSRF)."));
        finishWithError(new Error("OAuth state mismatch. Aborting login for security."));
        return;
      }

      if (!code) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(callbackHtml(false, "Missing authorization code."));
        finishWithError(new Error("OAuth callback did not contain an authorization code."));
        return;
      }

      try {
        const tokenSet = await request.exchange(code, effectiveRedirectUri);

        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(
          callbackHtml(
            true,
            "You are now signed in to CF Drop. You can close this browser tab and return to the app.",
          ),
        );
        finishWithResult(tokenSet);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        res.writeHead(500, { "Content-Type": "text/html; charset=utf-8" });
        res.end(callbackHtml(false, msg));
        finishWithError(err instanceof Error ? err : new Error(msg));
      }
    });

    const cleanup = () => {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      options.signal?.removeEventListener("abort", onAbort);
      try {
        server.close();
      } catch {
        // Ignore close error
      }
    };

    const finishWithResult = (result: OAuthTokenSet) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const finishWithError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      finishWithError(new Error("OAuth login cancelled."));
    };

    if (options.signal?.aborted) {
      finishWithError(new Error("OAuth login cancelled."));
      return;
    }
    options.signal?.addEventListener("abort", onAbort, { once: true });

    let effectiveRedirectUri = parsedRedirect.toString();

    server.on("error", (err) => {
      finishWithError(
        new Error(
          `Failed to start local OAuth callback server on ${bindHost}:${requestedPort}: ${err.message}`,
        ),
      );
    });

    server.listen(requestedPort, bindHost, async () => {
      const addr = server.address() as AddressInfo | null;
      if (addr && requestedPort === 0) {
        const updated = new URL(parsedRedirect.toString());
        updated.port = String(addr.port);
        effectiveRedirectUri = updated.toString();
      }

      timeoutHandle = setTimeout(() => {
        finishWithError(new Error("OAuth login timed out waiting for browser callback."));
      }, timeoutMs);

      try {
        await options.onAuthUrl?.({
          authorizeUrl: request.authorizeUrl(effectiveRedirectUri),
          redirectUri: effectiveRedirectUri,
        });
      } catch (err) {
        finishWithError(err instanceof Error ? err : new Error(String(err)));
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Flow 2: Pasted code + PKCE (SSH / VM / container)
// ---------------------------------------------------------------------------

/**
 * Reads what the user pasted: `code#state` as shown on the web app's callback page, or the whole
 * address the browser was sent to. Returns null when it is neither.
 */
export function parsePastedCode(input: string): { code: string; state: string } | null {
  const text = input.replace(/\s+/g, "");
  if (/^https?:\/\//i.test(text)) {
    if (!URL.canParse(text)) return null;
    const params = new URL(text).searchParams;
    const code = params.get("code");
    const state = params.get("state");
    return code && state ? { code, state } : null;
  }
  const [code, state, ...rest] = text.split("#");
  return code && state && rest.length === 0 ? { code, state } : null;
}

/**
 * Sign in from a machine without a browser: the user approves access on any device and pastes the
 * code shown there. The PKCE verifier never leaves this machine, so the code is useless elsewhere.
 */
export async function loginWithPastedCode(options: PastedCodeLoginOptions): Promise<OAuthTokenSet> {
  const issuerUrl = (options.issuerUrl ?? CF_OAUTH_DEFAULTS.ISSUER_URL).replace(/\/+$/, "");
  // Only CF Drop's own OAuth client may send the browser to the web app.
  const showsCode =
    options.clientId.trim() === CF_OAUTH_DEFAULTS.CLIENT_ID &&
    issuerUrl === CF_OAUTH_DEFAULTS.ISSUER_URL;
  const redirectUri = showsCode
    ? CF_OAUTH_DEFAULTS.HOSTED_REDIRECT_URI
    : (options.redirectUri ?? CF_OAUTH_DEFAULTS.REDIRECT_URI);

  const request = await createAuthorizationRequest(
    { ...options, issuerUrl },
    showsCode ? `${CLI_STATE_PREFIX}${generateState()}` : generateState(),
  );
  const isExpected = (input: string) => parsePastedCode(input)?.state === request.state;
  const pasted = parsePastedCode(
    await options.readCode({
      authorizeUrl: request.authorizeUrl(redirectUri),
      showsCode,
      isValid: isExpected,
    }),
  );
  if (!pasted || pasted.state !== request.state) {
    throw new Error("The pasted code does not belong to this sign-in. Please run login again.");
  }
  return request.exchange(pasted.code, redirectUri);
}

// ---------------------------------------------------------------------------
// Token Expiry Check, Silent Refresh & Revocation
// ---------------------------------------------------------------------------

export function isTokenExpiringSoon(
  tokens: OAuthTokenSet,
  bufferMs: number = CF_OAUTH_DEFAULTS.REFRESH_BUFFER_MS,
  nowMs: number = Date.now(),
): boolean {
  if (!tokens.expiresAt) return false;
  const expMs = Date.parse(tokens.expiresAt);
  if (Number.isNaN(expMs)) return false;
  return nowMs + bufferMs >= expMs;
}

/**
 * Exchange an OAuth `refresh_token` for a fresh access token.
 */
export async function refreshOAuthTokens(
  tokens: OAuthTokenSet,
  options: {
    clientSecret?: string;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<OAuthTokenSet> {
  if (!tokens.refreshToken) {
    throw new Error("OAuth access token expired and no refresh_token is available. Please run `cfdrop login`.");
  }
  if (!tokens.clientId) {
    throw new Error("OAuth clientId is missing from token session. Please run `cfdrop login`.");
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const issuerUrl = tokens.issuerUrl || CF_OAUTH_DEFAULTS.ISSUER_URL;
  const endpoints = await discoverOAuthEndpoints(issuerUrl, fetchImpl);

  const form = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: tokens.refreshToken,
    client_id: tokens.clientId,
  });
  if (options.clientSecret) {
    form.set("client_secret", options.clientSecret);
  }

  const res = await fetchImpl(endpoints.tokenEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: form.toString(),
  });

  const raw = (await res.json()) as RawTokenResponse;
  if (!res.ok || raw.error) {
    throw new Error(
      `Failed to refresh OAuth token: ${raw.error_description || raw.error || res.status}. Please run \`cfdrop login\`.`,
    );
  }

  const refreshed = buildTokenSet(raw, tokens.clientId, issuerUrl, tokens.refreshToken);
  if (tokens.userEmail && !refreshed.userEmail) {
    refreshed.userEmail = tokens.userEmail;
  }
  return refreshed;
}

/**
 * Revoke stored OAuth token (best-effort) and remove the local token file.
 */
export async function logoutOAuth(options: {
  tokenPath: string;
  clientSecret?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ revoked: boolean; removedLocalFile: boolean }> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const existing = await loadOAuthTokens(options.tokenPath);
  let revoked = false;

  if (existing && existing.clientId) {
    try {
      const endpoints = await discoverOAuthEndpoints(existing.issuerUrl, fetchImpl);
      const tokenToRevoke = existing.refreshToken ?? existing.accessToken;
      const form = new URLSearchParams({
        token: tokenToRevoke,
        client_id: existing.clientId,
      });
      if (options.clientSecret) {
        form.set("client_secret", options.clientSecret);
      }
      const res = await fetchImpl(endpoints.revocationEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      });
      revoked = res.ok;
    } catch {
      revoked = false;
    }
  }

  const removedLocalFile = await deleteOAuthTokens(options.tokenPath);
  return { revoked, removedLocalFile };
}

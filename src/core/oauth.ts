/**
 * Cloudflare OAuth 2.0 Core Module (Zero External Dependencies).
 *
 * Implements:
 * 1. OIDC Discovery (`/.well-known/openid-configuration`) with Cloudflare defaults
 * 2. Authorization Code Flow with PKCE (RFC 7636) + temporary local 127.0.0.1 callback server
 * 3. Device Authorization Grant (RFC 8628) for headless / SSH / VM / container environments
 * 4. Automatic silent Refresh Token rotation & secure local token persistence (`chmod 0600`)
 * 5. Token revocation on logout
 */

import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { bytesToBase64Url } from "../shared/crypto.ts";
import type { OAuthTokenSet } from "../shared/types.ts";

export const CF_OAUTH_DEFAULTS = {
  CLIENT_ID: "bb129fa485d56e71cbb9cec02abfdf03",
  ISSUER_URL: "https://dash.cloudflare.com",
  REDIRECT_URI: "http://127.0.0.1:8976/oauth/callback",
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
  deviceAuthorizationEndpoint: string;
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

export interface DeviceCodePromptInfo {
  userCode: string;
  verificationUri: string;
  verificationUriComplete?: string;
  expiresIn: number;
  interval: number;
}

export interface DeviceFlowLoginOptions extends OAuthLoginCommonOptions {
  /** Invoked as soon as the device verification code is issued so CLI/GUI can display it. */
  onDeviceCode: (info: DeviceCodePromptInfo) => void | Promise<void>;
  /** Optional polling status callback. */
  onPoll?: (attempt: number) => void;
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

interface RawDeviceAuthResponse {
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  verification_uri_complete?: string;
  expires_in?: number;
  interval?: number;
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
    deviceAuthorizationEndpoint: `${base}/oauth2/device/auth`,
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
      deviceAuthorizationEndpoint:
        typeof doc.device_authorization_endpoint === "string"
          ? doc.device_authorization_endpoint
          : fallback.deviceAuthorizationEndpoint,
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
  const accent = success ? "#22c55e" : "#ef4444";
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
      color-scheme: dark light;
      --bg-canvas: #090b10;
      --bg-glow: rgba(244, 125, 32, 0.11);
      --bg-surface: #121722;
      --border-subtle: rgba(148, 163, 184, 0.14);
      --text-primary: #f1f5f9;
      --text-secondary: #94a3b8;
      --shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg-canvas: #f6f8fb;
        --bg-glow: rgba(244, 125, 32, 0.09);
        --bg-surface: #ffffff;
        --border-subtle: #e2e8f0;
        --text-primary: #0f172a;
        --text-secondary: #475569;
        --shadow: 0 20px 50px rgba(15, 23, 42, 0.09);
      }
    }
    * { box-sizing: border-box; }
    body { margin:0; min-height:100vh; display:flex; flex-direction:column; align-items:center; justify-content:center;
           background-color:var(--bg-canvas); background-image:radial-gradient(640px circle at 50% 0%, var(--bg-glow), transparent 70%);
           color:var(--text-primary); font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif; padding:24px; -webkit-font-smoothing:antialiased; }
    .brand { display:flex; align-items:center; gap:9px; margin-bottom:18px; font-weight:700; font-size:15px; letter-spacing:-0.02em; }
    .card { max-width:420px; width:100%; background:var(--bg-surface); border:1px solid var(--border-subtle); border-radius:20px;
            padding:30px 28px; text-align:center; box-shadow:var(--shadow); }
    .dot { width:48px; height:48px; border-radius:14px; background:${accent}1f; border:1.5px solid ${accent}66;
           color:${accent}; display:grid; place-items:center; font-size:1.4rem; font-weight:700; margin:0 auto 16px; }
    h1 { margin:0 0 8px; font-size:19px; font-weight:700; letter-spacing:-0.025em; color:var(--text-primary); }
    p { margin:0; font-size:13.75px; color:var(--text-secondary); line-height:1.55; }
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
// Flow 1: Browser Authorization Code + PKCE (RFC 7636)
// ---------------------------------------------------------------------------

/**
 * Perform OAuth 2.0 Authorization Code Flow with PKCE using a local 127.0.0.1 callback server.
 */
export async function loginWithBrowserPkce(
  options: BrowserPkceLoginOptions,
): Promise<OAuthTokenSet> {
  if (!options.clientId?.trim()) {
    throw new Error("OAuth clientId is required.");
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const issuerUrl = (options.issuerUrl ?? CF_OAUTH_DEFAULTS.ISSUER_URL).replace(/\/+$/, "");
  const scopes = options.scopes?.length ? options.scopes : CF_OAUTH_DEFAULTS.SCOPES;
  const timeoutMs = options.timeoutMs ?? 180_000;

  const endpoints = await discoverOAuthEndpoints(issuerUrl, fetchImpl);
  const pkce = await generatePkcePair();
  const expectedState = generateState();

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

      if (!state || state !== expectedState) {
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
        const form = new URLSearchParams({
          grant_type: "authorization_code",
          client_id: options.clientId.trim(),
          code,
          redirect_uri: effectiveRedirectUri,
          code_verifier: pkce.codeVerifier,
        });
        if (options.clientSecret) {
          form.set("client_secret", options.clientSecret);
        }

        const tokenRes = await fetchImpl(endpoints.tokenEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: form.toString(),
        });

        const raw = (await tokenRes.json()) as RawTokenResponse;
        if (!tokenRes.ok || raw.error) {
          throw new Error(raw.error_description || raw.error || `HTTP ${tokenRes.status}`);
        }

        const tokenSet = buildTokenSet(raw, options.clientId.trim(), issuerUrl);
        const userEmail = await fetchUserEmailIfAvailable(
          endpoints.userinfoEndpoint,
          tokenSet.accessToken,
          fetchImpl,
        );
        if (userEmail) {
          tokenSet.userEmail = userEmail;
        }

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

      const authUrl = new URL(endpoints.authorizationEndpoint);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("client_id", options.clientId.trim());
      authUrl.searchParams.set("redirect_uri", effectiveRedirectUri);
      authUrl.searchParams.set("scope", scopes.join(" "));
      authUrl.searchParams.set("state", expectedState);
      authUrl.searchParams.set("code_challenge", pkce.codeChallenge);
      authUrl.searchParams.set("code_challenge_method", pkce.codeChallengeMethod);

      timeoutHandle = setTimeout(() => {
        finishWithError(new Error("OAuth login timed out waiting for browser callback."));
      }, timeoutMs);

      try {
        await options.onAuthUrl?.({
          authorizeUrl: authUrl.toString(),
          redirectUri: effectiveRedirectUri,
        });
      } catch (err) {
        finishWithError(err instanceof Error ? err : new Error(String(err)));
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Flow 2: OAuth 2.0 Device Authorization Grant (RFC 8628 — SSH / VM / Headless)
// ---------------------------------------------------------------------------

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("OAuth device login cancelled."));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("OAuth device login cancelled."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Perform OAuth 2.0 Device Authorization Grant (RFC 8628) — works over SSH, OrbStack VMs,
 * and remote containers without needing a localhost browser callback.
 */
export async function loginWithDeviceFlow(
  options: DeviceFlowLoginOptions,
): Promise<OAuthTokenSet> {
  if (!options.clientId?.trim()) {
    throw new Error("OAuth clientId is required.");
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const issuerUrl = (options.issuerUrl ?? CF_OAUTH_DEFAULTS.ISSUER_URL).replace(/\/+$/, "");
  const scopes = options.scopes?.length ? options.scopes : CF_OAUTH_DEFAULTS.SCOPES;
  const endpoints = await discoverOAuthEndpoints(issuerUrl, fetchImpl);

  // 1. Request device & user codes
  const initForm = new URLSearchParams({
    client_id: options.clientId.trim(),
    scope: scopes.join(" "),
  });

  const initRes = await fetchImpl(endpoints.deviceAuthorizationEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: initForm.toString(),
  });

  const initBody = (await initRes.json()) as RawDeviceAuthResponse;
  if (!initRes.ok || initBody.error || !initBody.device_code || !initBody.user_code) {
    throw new Error(
      `OAuth device authorization failed (${initRes.status}): ${
        initBody.error_description || initBody.error || "Invalid device authorization response"
      }`,
    );
  }

  const expiresIn = initBody.expires_in ?? 600;
  let intervalMs = Math.max(100, (initBody.interval ?? 5) * 1000);
  const deadline = Date.now() + Math.min(expiresIn * 1000, options.timeoutMs ?? expiresIn * 1000);

  await options.onDeviceCode({
    userCode: initBody.user_code,
    verificationUri: initBody.verification_uri ?? `${issuerUrl}/oauth2/device`,
    verificationUriComplete: initBody.verification_uri_complete,
    expiresIn,
    interval: Math.round(intervalMs / 1000),
  });

  // 2. Poll token endpoint until approved, denied, or expired
  let attempt = 0;
  while (Date.now() < deadline) {
    await sleep(intervalMs, options.signal);
    attempt++;
    options.onPoll?.(attempt);

    const pollForm = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: initBody.device_code,
      client_id: options.clientId.trim(),
    });
    if (options.clientSecret) {
      pollForm.set("client_secret", options.clientSecret);
    }

    const pollRes = await fetchImpl(endpoints.tokenEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: pollForm.toString(),
    });

    const raw = (await pollRes.json()) as RawTokenResponse;

    if (pollRes.ok && raw.access_token) {
      const tokenSet = buildTokenSet(raw, options.clientId.trim(), issuerUrl);
      const userEmail = await fetchUserEmailIfAvailable(
        endpoints.userinfoEndpoint,
        tokenSet.accessToken,
        fetchImpl,
      );
      if (userEmail) {
        tokenSet.userEmail = userEmail;
      }
      return tokenSet;
    }

    if (raw.error === "authorization_pending") {
      continue;
    }
    if (raw.error === "slow_down") {
      intervalMs += 5000;
      continue;
    }
    if (raw.error === "expired_token") {
      throw new Error("Device authorization code expired. Please run login again.");
    }
    if (raw.error === "access_denied") {
      throw new Error("OAuth authorization was denied by the user.");
    }

    throw new Error(
      `OAuth device token polling failed: ${raw.error_description || raw.error || pollRes.status}`,
    );
  }

  throw new Error("OAuth device authorization timed out.");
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

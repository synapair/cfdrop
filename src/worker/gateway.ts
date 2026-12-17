/**
 * cfdrop Gateway Worker (Cloudflare Workers ES Module).
 *
 * Responsibilities:
 * 1. Resolve file metadata from Workers KV (`meta:<slug>`)
 * 2. Enforce expiration timestamps (returns 404/410 + clean expired HTML page)
 * 3. Enforce password protection (PBKDF2-SHA256 verification + HMAC-SHA256 signed HttpOnly cookie
 *    + forced `Cache-Control: private, no-store`)
 * 4. Stream file content from R2 with proper MIME type and Cache-Control headers
 * 5. Record lightweight access logs asynchronously via `ctx.waitUntil` when tracking is enabled
 *
 * Design note:
 * This file intentionally uses ONLY `import type` (no runtime external imports) so that:
 * - `src/core/worker-generator.ts` can strip types and deploy it directly via Cloudflare REST API
 * - `wrangler deploy src/worker/gateway.ts` works out of the box
 * - Node.js tests can import and invoke `gateway.fetch(...)` directly without mocking a bundler
 */

import type {
  FileMetadata,
  TrackerEvent,
  TrackerSummary,
} from "../shared/types.ts";
import type {
  ExecutionContextLike,
  KVNamespaceLike,
  R2BucketLike,
  WorkersRequest,
} from "./cf-types.ts";

export interface GatewayEnv {
  /** Workers KV namespace storing file metadata (`meta:*`), optional KV blobs (`blob:*`), and tracker logs (`track:*`). */
  META_KV: KVNamespaceLike;
  /** Cloudflare R2 bucket storing raw file payloads (optional when running in KV-only fallback mode). */
  FILES_BUCKET?: R2BucketLike;
  /** Secret key (`secret_text` binding) used to sign & verify password auth cookies via HMAC-SHA256. */
  AUTH_SECRET: string;
  /** Optional site title override shown on password/status HTML pages. */
  SITE_TITLE?: string;
  /** Optional default fallback language ("en", "ja", "zh", "ko", "es", "fr", "de"). Default: "en". */
  DEFAULT_LANG?: string;
  /** Optional status code for expired links ("404" by default, or "410"). */
  EXPIRED_STATUS_CODE?: string;
}

/**
 * Build-time defaults (may be replaced by `worker-generator.ts` during deployment).
 */
const GATEWAY_CONFIG = {
  version: "0.1.0",
  defaultSiteTitle: "cfdrop",
  cookieName: "cf_drop_auth",
  authCookieTtlSeconds: 86_400, // 24 hours
  trackEventTtlSeconds: 2_592_000, // 30 days
  trackRecentLimit: 20,
} as const;

const KV_META_PREFIX = "meta:";
const KV_TRACK_EVENT_PREFIX = "track:event:";
const KV_TRACK_SUMMARY_PREFIX = "track:summary:";
const PASSWORD_HASH_PREFIX = "pbkdf2_sha256";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// ---------------------------------------------------------------------------
// Crypto & Auth Cookie Helpers (Web Crypto API)
// ---------------------------------------------------------------------------

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded =
    input.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (input.length % 4)) % 4);
  return base64ToBytes(padded);
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

async function verifyPasswordHash(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== PASSWORD_HASH_PREFIX) {
    return false;
  }

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations <= 0 || iterations > 1_000_000) {
    return false;
  }

  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = base64ToBytes(parts[2]!);
    expected = base64ToBytes(parts[3]!);
  } catch {
    return false;
  }

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as BufferSource,
      iterations,
    },
    keyMaterial,
    expected.length * 8,
  );

  return timingSafeEqual(new Uint8Array(derivedBits), expected);
}

async function signHmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(message));
  return new Uint8Array(sig);
}

interface AuthTokenPayload {
  /** Slug this cookie unlocks (prevents cross-slug replay). */
  slug: string;
  /** Token expiration timestamp in epoch milliseconds. */
  exp: number;
  /** Short fingerprint of passwordHash so rotating a file's password invalidates old cookies. */
  v: string;
}

function getPasswordFingerprint(passwordHash: string): string {
  // Last 12 chars of the derived hash portion suffice to detect password changes.
  return passwordHash.slice(-12);
}

async function createAuthToken(
  secret: string,
  slug: string,
  passwordHash: string,
  ttlSeconds: number,
): Promise<string> {
  const payload: AuthTokenPayload = {
    slug,
    exp: Date.now() + ttlSeconds * 1000,
    v: getPasswordFingerprint(passwordHash),
  };
  const payloadEncoded = bytesToBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const signature = await signHmacSha256(secret, payloadEncoded);
  return `${payloadEncoded}.${bytesToBase64Url(signature)}`;
}

async function verifyAuthToken(
  secret: string,
  token: string,
  expectedSlug: string,
  expectedPasswordHash: string,
): Promise<boolean> {
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0 || dotIndex !== token.lastIndexOf(".")) {
    return false;
  }

  const payloadEncoded = token.slice(0, dotIndex);
  const sigEncoded = token.slice(dotIndex + 1);
  if (!payloadEncoded || !sigEncoded) {
    return false;
  }

  let providedSig: Uint8Array;
  try {
    providedSig = base64UrlToBytes(sigEncoded);
  } catch {
    return false;
  }

  const expectedSig = await signHmacSha256(secret, payloadEncoded);
  if (!timingSafeEqual(providedSig, expectedSig)) {
    return false;
  }

  try {
    const payloadJson = textDecoder.decode(base64UrlToBytes(payloadEncoded));
    const payload = JSON.parse(payloadJson) as Partial<AuthTokenPayload>;
    if (
      payload.slug !== expectedSlug ||
      typeof payload.exp !== "number" ||
      payload.exp <= Date.now() ||
      payload.v !== getPasswordFingerprint(expectedPasswordHash)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) {
    return cookies;
  }
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const name = part.slice(0, eqIndex).trim();
    const value = part.slice(eqIndex + 1).trim();
    if (name) {
      cookies[name] = value;
    }
  }
  return cookies;
}

function buildCookiePath(slug: string): string {
  const encodedSegments = slug
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `/${encodedSegments}`;
}

// ---------------------------------------------------------------------------
// Gateway i18n (Default: English "en", auto-negotiated via Accept-Language)
// ---------------------------------------------------------------------------

interface GatewayStrings {
  rootDesc: string;
  notFoundTitle: string;
  notFoundDesc: string;
  missingBodyDesc: string;
  expiredTitle: string;
  expiredDesc: string;
  configErrorTitle: string;
  configErrorDesc: string;
  authPageTitle: string;
  authHeading: string;
  authDesc: string;
  authLabel: string;
  authSubmit: string;
  authWrongPassword: string;
}

const GATEWAY_STRINGS: Record<string, GatewayStrings> = {
  en: {
    rootDesc: "BYOA static file delivery gateway is running. Open a shared file URL directly to access it.",
    notFoundTitle: "404 Not Found",
    notFoundDesc: "The requested file does not exist or has been deleted.",
    missingBodyDesc: "The file payload could not be found in storage.",
    expiredTitle: "Link Expired",
    expiredDesc: "This shared link has expired and is no longer accessible.",
    configErrorTitle: "Configuration Error",
    configErrorDesc: "AUTH_SECRET is not configured on this gateway. Please redeploy the Worker.",
    authPageTitle: "Password Required",
    authHeading: "Password Protected",
    authDesc: "Enter the password to access this file.",
    authLabel: "Password",
    authSubmit: "Unlock File",
    authWrongPassword: "Incorrect password. Please try again.",
  },
  ja: {
    rootDesc: "BYOA 静的ファイル配信ゲートウェイが稼働中です。共有されたファイルURLへ直接アクセスしてください。",
    notFoundTitle: "404 Not Found",
    notFoundDesc: "指定されたファイルは存在しないか、削除されました。",
    missingBodyDesc: "ファイル本体がストレージから見つかりませんでした。",
    expiredTitle: "リンクの有効期限が切れました",
    expiredDesc: "この共有リンクは有効期限を過ぎたため、ファイルへアクセスできません。",
    configErrorTitle: "設定エラー",
    configErrorDesc: "ゲートウェイの AUTH_SECRET が設定されていません。Workerを再デプロイしてください。",
    authPageTitle: "パスワード認証",
    authHeading: "パスワードで保護されています",
    authDesc: "このファイルへアクセスするにはパスワードを入力してください。",
    authLabel: "パスワード",
    authSubmit: "認証してファイルを開く",
    authWrongPassword: "パスワードが正しくありません。",
  },
  zh: {
    rootDesc: "BYOA 静态文件分发网关正在运行中。请直接访问分享的文件链接。",
    notFoundTitle: "404 未找到",
    notFoundDesc: "请求的文件不存在或已被删除。",
    missingBodyDesc: "在存储中找不到该文件内容。",
    expiredTitle: "链接已过期",
    expiredDesc: "此分享链接已超过有效期，无法再访问该文件。",
    configErrorTitle: "配置错误",
    configErrorDesc: "网关未配置 AUTH_SECRET，请重新部署 Worker。",
    authPageTitle: "需要密码",
    authHeading: "此文件受密码保护",
    authDesc: "请输入密码以访问此文件。",
    authLabel: "密码",
    authSubmit: "验证并打开文件",
    authWrongPassword: "密码不正确，请重试。",
  },
  ko: {
    rootDesc: "BYOA 정적 파일 배포 게이트웨이가 실행 중입니다. 공유된 파일 URL로 직접 접속해 주세요.",
    notFoundTitle: "404 찾을 수 없음",
    notFoundDesc: "요청한 파일이 존재하지 않거나 삭제되었습니다.",
    missingBodyDesc: "스토리지에서 파일 본문을 찾을 수 없습니다.",
    expiredTitle: "링크가 만료되었습니다",
    expiredDesc: "이 공유 링크는 유효 기간이 지나 더 이상 접근할 수 없습니다.",
    configErrorTitle: "설정 오류",
    configErrorDesc: "게이트웨이에 AUTH_SECRET이 설정되지 않았습니다. Worker를 다시 배포해 주세요.",
    authPageTitle: "비밀번호 인증",
    authHeading: "비밀번호로 보호된 파일",
    authDesc: "이 파일에 접근하려면 비밀번호를 입력하세요.",
    authLabel: "비밀번호",
    authSubmit: "인증하고 파일 열기",
    authWrongPassword: "비밀번호가 올바르지 않습니다.",
  },
  es: {
    rootDesc: "La pasarela de archivos estáticos BYOA está activa. Accede directamente a una URL compartida.",
    notFoundTitle: "404 No encontrado",
    notFoundDesc: "El archivo solicitado no existe o fue eliminado.",
    missingBodyDesc: "No se encontró el contenido del archivo en el almacenamiento.",
    expiredTitle: "Enlace expirado",
    expiredDesc: "Este enlace compartido ha expirado y ya no está disponible.",
    configErrorTitle: "Error de configuración",
    configErrorDesc: "AUTH_SECRET no está configurado en esta pasarela. Vuelve a desplegar el Worker.",
    authPageTitle: "Contraseña requerida",
    authHeading: "Protegido con contraseña",
    authDesc: "Introduce la contraseña para acceder a este archivo.",
    authLabel: "Contraseña",
    authSubmit: "Desbloquear archivo",
    authWrongPassword: "Contraseña incorrecta. Inténtalo de nuevo.",
  },
  fr: {
    rootDesc: "La passerelle de fichiers statiques BYOA est active. Ouvrez directement une URL partagée.",
    notFoundTitle: "404 Introuvable",
    notFoundDesc: "Le fichier demandé n'existe pas ou a été supprimé.",
    missingBodyDesc: "Le contenu du fichier est introuvable dans le stockage.",
    expiredTitle: "Lien expiré",
    expiredDesc: "Ce lien partagé a expiré et n'est plus accessible.",
    configErrorTitle: "Erreur de configuration",
    configErrorDesc: "AUTH_SECRET n'est pas configuré sur cette passerelle. Veuillez redéployer le Worker.",
    authPageTitle: "Mot de passe requis",
    authHeading: "Protégé par mot de passe",
    authDesc: "Saisissez le mot de passe pour accéder à ce fichier.",
    authLabel: "Mot de passe",
    authSubmit: "Déverrouiller le fichier",
    authWrongPassword: "Mot de passe incorrect. Veuillez réessayer.",
  },
  de: {
    rootDesc: "Das BYOA-Gateway für statische Dateien ist aktiv. Öffne direkt eine geteilte Datei-URL.",
    notFoundTitle: "404 Nicht gefunden",
    notFoundDesc: "Die angeforderte Datei existiert nicht oder wurde gelöscht.",
    missingBodyDesc: "Der Dateiinhalt wurde im Speicher nicht gefunden.",
    expiredTitle: "Link abgelaufen",
    expiredDesc: "Dieser geteilte Link ist abgelaufen und nicht mehr erreichbar.",
    configErrorTitle: "Konfigurationsfehler",
    configErrorDesc: "AUTH_SECRET ist nicht konfiguriert. Bitte den Worker erneut deployen.",
    authPageTitle: "Passwort erforderlich",
    authHeading: "Passwortgeschützt",
    authDesc: "Gib das Passwort ein, um auf diese Datei zuzugreifen.",
    authLabel: "Passwort",
    authSubmit: "Datei entsperren",
    authWrongPassword: "Falsches Passwort. Bitte erneut versuchen.",
  },
};

function resolveGatewayLocale(
  acceptLanguage: string | null,
  defaultLang?: string,
): { lang: string; strings: GatewayStrings } {
  const normalizedFallback =
    defaultLang && GATEWAY_STRINGS[defaultLang.toLowerCase().split("-")[0]!]
      ? defaultLang.toLowerCase().split("-")[0]!
      : "en";

  if (acceptLanguage) {
    const candidates = acceptLanguage
      .split(",")
      .map((part) => {
        const [langPart, ...params] = part.trim().split(";");
        let q = 1;
        for (const p of params) {
          const trimmed = p.trim();
          if (trimmed.startsWith("q=")) {
            const parsed = Number(trimmed.slice(2));
            if (!Number.isNaN(parsed)) q = parsed;
          }
        }
        return { lang: (langPart ?? "").trim().toLowerCase(), q };
      })
      .filter((c) => c.lang && c.q > 0)
      .sort((a, b) => b.q - a.q);

    for (const c of candidates) {
      if (c.lang === "*") {
        return { lang: normalizedFallback, strings: GATEWAY_STRINGS[normalizedFallback]! };
      }
      const primary = c.lang.split("-")[0]!;
      if (GATEWAY_STRINGS[primary]) {
        return { lang: primary, strings: GATEWAY_STRINGS[primary]! };
      }
    }
  }

  return { lang: normalizedFallback, strings: GATEWAY_STRINGS[normalizedFallback]! };
}

// ---------------------------------------------------------------------------
// HTML Rendering Helpers (Escaped & CSP-hardened)
// ---------------------------------------------------------------------------

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function htmlResponse(html: string, status: number, extraHeaders?: Record<string, string>): Response {
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    "Pragma": "no-cache",
    "Vary": "Accept-Language",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  });
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new Response(html, { status, headers });
}

function renderLayout(lang: string, title: string, siteTitle: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} - ${escapeHtml(siteTitle)}</title>
  <style>
    :root {
      color-scheme: dark light;
      --bg-canvas: #090d14;
      --bg-surface: #131b29;
      --bg-input: #0c121c;
      --border-subtle: rgba(148, 163, 184, 0.14);
      --border-default: rgba(148, 163, 184, 0.22);
      --text-primary: #f1f5f9;
      --text-secondary: #94a3b8;
      --accent: #f38020;
      --accent-hover: #fb923c;
      --focus-ring: 0 0 0 3px rgba(243, 128, 32, 0.3);
      --danger-soft: rgba(239, 68, 68, 0.14);
      --danger-border: rgba(239, 68, 68, 0.38);
      --danger-text: #fca5a5;
      --shadow: 0 20px 50px rgba(0, 0, 0, 0.55);
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg-canvas: #f4f6fa;
        --bg-surface: #ffffff;
        --bg-input: #ffffff;
        --border-subtle: #e2e8f0;
        --border-default: #cbd5e1;
        --text-primary: #0f172a;
        --text-secondary: #475569;
        --accent: #ea580c;
        --accent-hover: #f38020;
        --focus-ring: 0 0 0 3px rgba(234, 88, 12, 0.22);
        --danger-soft: rgba(220, 38, 38, 0.1);
        --danger-border: rgba(220, 38, 38, 0.32);
        --danger-text: #dc2626;
        --shadow: 0 20px 50px rgba(15, 23, 42, 0.12);
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 14px;
      line-height: 1.5;
      background: var(--bg-canvas);
      color: var(--text-primary);
      padding: 24px;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      width: 100%;
      max-width: 420px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 16px;
      padding: 28px;
      box-shadow: var(--shadow);
    }
    h1 { margin: 0 0 8px; font-size: 18px; font-weight: 700; letter-spacing: -0.02em; color: var(--text-primary); }
    p { margin: 0 0 18px; font-size: 13.5px; color: var(--text-secondary); line-height: 1.5; }
    .meta {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12.5px;
      color: var(--text-secondary);
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      padding: 8px 12px;
      border-radius: 8px;
      margin-bottom: 18px;
      word-break: break-all;
    }
    label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; color: var(--text-primary); }
    input[type="password"] {
      width: 100%;
      padding: 9px 12px;
      border-radius: 8px;
      border: 1px solid var(--border-default);
      background: var(--bg-input);
      color: var(--text-primary);
      font-size: 14px;
      margin-bottom: 14px;
    }
    input[type="password"]:focus { outline: none; border-color: var(--accent); box-shadow: var(--focus-ring); }
    button {
      width: 100%;
      padding: 10px 16px;
      border: none;
      border-radius: 8px;
      background: var(--accent);
      color: #ffffff;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
    }
    button:hover { background: var(--accent-hover); }
    .error {
      background: var(--danger-soft);
      border: 1px solid var(--danger-border);
      color: var(--danger-text);
      padding: 9px 12px;
      border-radius: 8px;
      font-size: 13px;
      margin-bottom: 14px;
    }
  </style>
</head>
<body>
  <main class="card">
    ${bodyHtml}
  </main>
</body>
</html>`;
}

function renderPasswordForm(
  lang: string,
  strings: GatewayStrings,
  siteTitle: string,
  meta: FileMetadata,
  errorMessage?: string,
): string {
  const errorBanner = errorMessage
    ? `<div class="error" role="alert">${escapeHtml(errorMessage)}</div>`
    : "";
  return renderLayout(
    lang,
    strings.authPageTitle,
    siteTitle,
    `<h1>${escapeHtml(strings.authHeading)}</h1>
    <p>${escapeHtml(strings.authDesc)}</p>
    <div class="meta">${escapeHtml(meta.fileName)}</div>
    ${errorBanner}
    <form method="POST" action="${escapeHtml(buildCookiePath(meta.slug))}">
      <label for="password">${escapeHtml(strings.authLabel)}</label>
      <input id="password" name="password" type="password" required autofocus autocomplete="current-password" />
      <button type="submit">${escapeHtml(strings.authSubmit)}</button>
    </form>`,
  );
}

function renderStatusPage(
  lang: string,
  siteTitle: string,
  heading: string,
  description: string,
): string {
  return renderLayout(
    lang,
    heading,
    siteTitle,
    `<h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(description)}</p>`,
  );
}

// ---------------------------------------------------------------------------
// Content-Disposition & Header Helpers
// ---------------------------------------------------------------------------

function buildContentDisposition(fileName: string): string {
  const safeAscii = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  const encodedUtf8 = encodeURIComponent(fileName);
  return `inline; filename="${safeAscii}"; filename*=UTF-8''${encodedUtf8}`;
}

// ---------------------------------------------------------------------------
// Lightweight Access Tracker (Asynchronous via ctx.waitUntil)
// ---------------------------------------------------------------------------

function generateShortId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function recordAccess(
  env: GatewayEnv,
  request: WorkersRequest,
  meta: FileMetadata,
): Promise<void> {
  const now = new Date();
  const country =
    request.cf?.country ?? request.headers.get("CF-IPCountry") ?? "XX";
  const region = request.cf?.region ?? undefined;
  const colo = request.cf?.colo ?? undefined;
  const userAgent = request.headers.get("User-Agent")?.slice(0, 256) ?? undefined;
  const referer = request.headers.get("Referer")?.slice(0, 512) ?? undefined;

  const event: TrackerEvent = {
    accessedAt: now.toISOString(),
    slug: meta.slug,
    method: request.method,
    country,
    ...(region ? { region } : {}),
    ...(colo ? { colo } : {}),
    ...(userAgent ? { userAgent } : {}),
    ...(referer ? { referer } : {}),
  };

  // 1. Write collision-free individual log entry (with automatic KV expiration TTL).
  const eventKey = `${KV_TRACK_EVENT_PREFIX}${meta.slug}:${now.getTime()}-${generateShortId()}`;
  await env.META_KV.put(eventKey, JSON.stringify(event), {
    expirationTtl: GATEWAY_CONFIG.trackEventTtlSeconds,
  });

  // 2. Best-effort update of aggregated summary key for instant `stats` lookup.
  // Note: KV is eventually consistent; for high-concurrency analytics in production,
  // consider upgrading this hook to Cloudflare Workers Analytics Engine or D1.
  const summaryKey = `${KV_TRACK_SUMMARY_PREFIX}${meta.slug}`;
  const existing = await env.META_KV.get<TrackerSummary>(summaryKey, "json");

  const countries: Record<string, number> = existing?.countries
    ? { ...existing.countries }
    : {};
  countries[country] = (countries[country] ?? 0) + 1;

  const recent = [event, ...(existing?.recent ?? [])].slice(
    0,
    GATEWAY_CONFIG.trackRecentLimit,
  );

  const summary: TrackerSummary = {
    slug: meta.slug,
    totalViews: (existing?.totalViews ?? 0) + 1,
    lastAccessedAt: event.accessedAt,
    countries,
    recent,
  };

  await env.META_KV.put(summaryKey, JSON.stringify(summary));
}

// ---------------------------------------------------------------------------
// Main Worker Fetch Handler
// ---------------------------------------------------------------------------

function extractSlug(pathname: string): string | null {
  const trimmed = pathname.replace(/^\/+/, "").replace(/\/+$/, "");
  if (!trimmed) {
    return null;
  }
  try {
    return trimmed
      .split("/")
      .map((seg) => decodeURIComponent(seg))
      .join("/");
  } catch {
    return null;
  }
}

export default {
  async fetch(
    request: WorkersRequest,
    env: GatewayEnv,
    ctx: ExecutionContextLike,
  ): Promise<Response> {
    const url = new URL(request.url);
    const siteTitle = env.SITE_TITLE || GATEWAY_CONFIG.defaultSiteTitle;
    const { lang, strings } = resolveGatewayLocale(
      request.headers.get("Accept-Language"),
      env.DEFAULT_LANG,
    );

    // Built-in health endpoint for CLI/GUI verification
    if (url.pathname === "/_health") {
      return new Response(
        JSON.stringify({
          ok: true,
          service: "cfdrop-gateway",
          version: GATEWAY_CONFIG.version,
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          },
        },
      );
    }

    // Root path (never lists uploaded files)
    if (url.pathname === "/" || url.pathname === "") {
      return htmlResponse(
        renderStatusPage(lang, siteTitle, siteTitle, strings.rootDesc),
        200,
      );
    }

    if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD, POST", "Cache-Control": "no-store" },
      });
    }

    const slug = extractSlug(url.pathname);
    if (!slug) {
      return htmlResponse(
        renderStatusPage(lang, siteTitle, strings.notFoundTitle, strings.notFoundDesc),
        404,
      );
    }

    // 1. Fetch metadata from Workers KV
    const meta = await env.META_KV.get<FileMetadata>(`${KV_META_PREFIX}${slug}`, "json");
    if (!meta) {
      return htmlResponse(
        renderStatusPage(lang, siteTitle, strings.notFoundTitle, strings.notFoundDesc),
        404,
      );
    }

    // 2. Expiration check
    if (meta.expiresAt) {
      const expiresMs = Date.parse(meta.expiresAt);
      if (!Number.isNaN(expiresMs) && Date.now() >= expiresMs) {
        const expiredStatus = env.EXPIRED_STATUS_CODE === "410" ? 410 : 404;
        return htmlResponse(
          renderStatusPage(lang, siteTitle, strings.expiredTitle, strings.expiredDesc),
          expiredStatus,
        );
      }
    }

    // 3. Password protection check
    const isPasswordProtected = Boolean(meta.passwordHash);
    if (isPasswordProtected && meta.passwordHash) {
      if (!env.AUTH_SECRET) {
        return htmlResponse(
          renderStatusPage(lang, siteTitle, strings.configErrorTitle, strings.configErrorDesc),
          500,
        );
      }

      // Handle password form submission
      if (request.method === "POST") {
        let submittedPassword = "";
        const contentType = request.headers.get("Content-Type") ?? "";
        if (contentType.includes("application/json")) {
          try {
            const body = (await request.json()) as { password?: unknown };
            if (typeof body.password === "string") {
              submittedPassword = body.password;
            }
          } catch {
            submittedPassword = "";
          }
        } else {
          try {
            const formData = await request.formData();
            const field = formData.get("password");
            if (typeof field === "string") {
              submittedPassword = field;
            }
          } catch {
            submittedPassword = "";
          }
        }

        const isValid =
          submittedPassword.length > 0 &&
          (await verifyPasswordHash(submittedPassword, meta.passwordHash));

        if (!isValid) {
          return htmlResponse(
            renderPasswordForm(lang, strings, siteTitle, meta, strings.authWrongPassword),
            401,
          );
        }

        const token = await createAuthToken(
          env.AUTH_SECRET,
          meta.slug,
          meta.passwordHash,
          GATEWAY_CONFIG.authCookieTtlSeconds,
        );

        const cookieAttributes = [
          `${GATEWAY_CONFIG.cookieName}=${token}`,
          `Path=${buildCookiePath(meta.slug)}`,
          `Max-Age=${GATEWAY_CONFIG.authCookieTtlSeconds}`,
          "HttpOnly",
          "SameSite=Lax",
        ];
        if (url.protocol === "https:") {
          cookieAttributes.push("Secure");
        }

        return new Response(null, {
          status: 303,
          headers: {
            Location: buildCookiePath(meta.slug),
            "Set-Cookie": cookieAttributes.join("; "),
            "Cache-Control": "private, no-store",
            Pragma: "no-cache",
          },
        });
      }

      // Verify existing signed auth cookie for GET / HEAD
      const cookies = parseCookies(request.headers.get("Cookie"));
      const authCookie = cookies[GATEWAY_CONFIG.cookieName];
      const isAuthenticated =
        typeof authCookie === "string" &&
        (await verifyAuthToken(env.AUTH_SECRET, authCookie, meta.slug, meta.passwordHash));

      if (!isAuthenticated) {
        return htmlResponse(renderPasswordForm(lang, strings, siteTitle, meta), 401);
      }
    } else if (request.method === "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" },
      });
    }

    // 4. Fetch file content from KV (fallback mode) or R2 (primary mode)
    let payloadBody: BodyInit | null = null;
    let contentLength = meta.size;
    let etag: string | undefined;

    if (meta.storage === "kv") {
      const blobKey = meta.kvBlobKey || `blob:${meta.slug}`;
      if (request.method === "HEAD") {
        // Avoid reading the full binary payload on HEAD; verify metadata existence is already done.
        payloadBody = null;
      } else {
        const buffer = await env.META_KV.get(blobKey, "arrayBuffer");
        if (!buffer) {
          return htmlResponse(
            renderStatusPage(lang, siteTitle, strings.notFoundTitle, strings.missingBodyDesc),
            404,
          );
        }
        payloadBody = buffer;
        contentLength = buffer.byteLength;
      }
    } else {
      if (!env.FILES_BUCKET) {
        return htmlResponse(
          renderStatusPage(lang, siteTitle, strings.notFoundTitle, strings.missingBodyDesc),
          404,
        );
      }

      const r2Object =
        request.method === "HEAD"
          ? await env.FILES_BUCKET.head(meta.r2Key)
          : await env.FILES_BUCKET.get(meta.r2Key);

      if (!r2Object) {
        return htmlResponse(
          renderStatusPage(lang, siteTitle, strings.notFoundTitle, strings.missingBodyDesc),
          404,
        );
      }

      contentLength = r2Object.size ?? meta.size;
      etag = r2Object.httpEtag;
      payloadBody =
        request.method === "HEAD"
          ? null
          : ("body" in r2Object ? (r2Object.body as BodyInit | null) : null);
    }

    // 5. Build response headers with Cache-Control enforcement
    const headers = new Headers();
    headers.set("Content-Type", meta.contentType || "application/octet-stream");
    headers.set("Content-Length", String(contentLength));
    headers.set("Content-Disposition", buildContentDisposition(meta.fileName));
    headers.set("X-Content-Type-Options", "nosniff");

    if (etag) {
      headers.set("ETag", etag);
    }

    if (isPasswordProtected) {
      // Strictly prevent CDN / shared proxy caching for password-protected files
      headers.set("Cache-Control", "private, no-store");
      headers.set("Pragma", "no-cache");
      headers.set("Vary", "Cookie");
    } else {
      headers.set("Cache-Control", meta.cacheControl || "public, max-age=3600");
    }

    // 6. Lightweight tracker (non-blocking via ctx.waitUntil)
    if (meta.trackingEnabled && request.method === "GET") {
      ctx.waitUntil(
        recordAccess(env, request, meta).catch(() => {
          // Never fail file delivery due to analytics write errors
        }),
      );
    }

    return new Response(payloadBody, {
      status: 200,
      headers,
    });
  },
};

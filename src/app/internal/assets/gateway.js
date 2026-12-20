// src/shared/constants.ts
var APP_DISPLAY_NAME = "CF Drop";
var APP_NAME = "cfdrop";
var APP_VERSION = "0.2.1";
var DEFAULTS = {
  WORKER_NAME: APP_NAME,
  R2_BUCKET_NAME: APP_NAME,
  KV_NAMESPACE_TITLE: APP_NAME,
  SITE_TITLE: APP_DISPLAY_NAME,
  CACHE_CONTROL: "public, max-age=3600",
  COMPATIBILITY_DATE: "2025-01-01",
  COOKIE_NAME: "cfdrop_auth",
  LEGACY_COOKIE_NAME: "cf_drop_auth",
  AUTH_COOKIE_TTL_SECONDS: 60 * 60 * 24,
  // 24 hours
  TRACK_EVENT_TTL_SECONDS: 60 * 60 * 24 * 30,
  // 30 days
  TRACK_SUMMARY_RECENT_LIMIT: 20,
  GATEWAY_VERSION: APP_VERSION
};

// src/shared/types.ts
var KV_PREFIX = {
  /** File metadata key: `meta:<slug>` */
  META: "meta:",
  /** File binary payload key when stored in KV fallback mode: `blob:<slug>` */
  BLOB: "blob:",
  /** Individual tracker access log key: `track:event:<slug>:<ts>-<rand>` */
  TRACK_EVENT: "track:event:",
  /** Aggregated tracker summary key: `track:summary:<slug>` */
  TRACK_SUMMARY: "track:summary:"
};
var KV_MAX_BLOB_BYTES = 25 * 1024 * 1024;

// src/shared/crypto.ts
var PASSWORD_HASH_PREFIX = "pbkdf2_sha256";
var textEncoder = new TextEncoder();
function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlToBytes(input) {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - input.length % 4) % 4);
  return base64ToBytes(padded);
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}
async function verifyPassword(password, storedHash) {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== PASSWORD_HASH_PREFIX) {
    return false;
  }
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations <= 0 || iterations > 1e6) {
    return false;
  }
  let salt;
  let expected;
  try {
    salt = base64ToBytes(parts[2]);
    expected = base64ToBytes(parts[3]);
  } catch {
    return false;
  }
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations
    },
    keyMaterial,
    expected.length * 8
  );
  return timingSafeEqual(new Uint8Array(derivedBits), expected);
}

// src/worker/auth.ts
var textEncoder2 = new TextEncoder();
var textDecoder = new TextDecoder();
function getPasswordFingerprint(passwordHash) {
  return passwordHash.slice(-12);
}
async function signHmacSha256(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder2.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder2.encode(message));
  return new Uint8Array(sig);
}
async function createAuthToken(secret, slug, passwordHash, ttlSeconds) {
  const payload = {
    slug,
    exp: Date.now() + ttlSeconds * 1e3,
    v: getPasswordFingerprint(passwordHash)
  };
  const payloadEncoded = bytesToBase64Url(textEncoder2.encode(JSON.stringify(payload)));
  const signature = await signHmacSha256(secret, payloadEncoded);
  return `${payloadEncoded}.${bytesToBase64Url(signature)}`;
}
async function verifyAuthToken(secret, token, expectedSlug, expectedPasswordHash) {
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0 || dotIndex !== token.lastIndexOf(".")) {
    return false;
  }
  const payloadEncoded = token.slice(0, dotIndex);
  const sigEncoded = token.slice(dotIndex + 1);
  if (!payloadEncoded || !sigEncoded) {
    return false;
  }
  let providedSig;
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
    const payload = JSON.parse(payloadJson);
    return payload.slug === expectedSlug && typeof payload.exp === "number" && payload.exp > Date.now() && payload.v === getPasswordFingerprint(expectedPasswordHash);
  } catch {
    return false;
  }
}
function parseCookies(cookieHeader) {
  const cookies = {};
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
function buildCookiePath(slug) {
  const encodedSegments = slug.split("/").map((segment) => encodeURIComponent(segment)).join("/");
  return `/${encodedSegments}`;
}

// src/shared/i18n.ts
var SUPPORTED_LOCALES = ["en", "ja", "zh", "ko", "es", "fr", "de"];
var DEFAULT_LOCALE = "en";
var SUPPORTED_SET = new Set(SUPPORTED_LOCALES);
function normalizeLocale(raw, fallback = DEFAULT_LOCALE) {
  if (!raw) return fallback;
  const cleaned = raw.trim().toLowerCase().replace(/_/g, "-");
  if (!cleaned) return fallback;
  if (SUPPORTED_SET.has(cleaned)) {
    return cleaned;
  }
  const primary = cleaned.split("-")[0];
  if (SUPPORTED_SET.has(primary)) {
    return primary;
  }
  return fallback;
}
function parseAcceptLanguage(header, fallback = DEFAULT_LOCALE) {
  if (!header) return fallback;
  const candidates = header.split(",").map((part) => {
    const [langPart, ...params] = part.trim().split(";");
    let q = 1;
    for (const param of params) {
      const trimmed = param.trim();
      if (trimmed.startsWith("q=")) {
        const parsed = Number(trimmed.slice(2));
        if (!Number.isNaN(parsed)) q = parsed;
      }
    }
    return { lang: (langPart ?? "").trim().toLowerCase(), q };
  }).filter((entry) => entry.lang && entry.q > 0).sort((a, b) => b.q - a.q);
  for (const { lang } of candidates) {
    if (lang === "*") return fallback;
    const primary = lang.split("-")[0];
    if (SUPPORTED_SET.has(lang)) return lang;
    if (SUPPORTED_SET.has(primary)) return primary;
  }
  return fallback;
}

// src/worker/i18n/de.ts
var de = {
  statusActiveBadge: "Edge-Auslieferung aktiv",
  rootDesc: "Der BYOA-Worker f\xFCr statische Dateien l\xE4uft auf Cloudflare Edge. \xD6ffne direkt eine geteilte Datei-URL.",
  notFoundTitle: "404 Nicht gefunden",
  notFoundDesc: "Die angeforderte Datei existiert nicht oder wurde gel\xF6scht.",
  missingBodyDesc: "Der Dateiinhalt wurde im Speicher nicht gefunden.",
  expiredTitle: "Link abgelaufen",
  expiredDesc: "Dieser geteilte Link ist abgelaufen und nicht mehr erreichbar.",
  configErrorTitle: "Konfigurationsfehler",
  configErrorDesc: "AUTH_SECRET ist nicht konfiguriert. Bitte mit cfdrop deploy erneut deployen.",
  authPageTitle: "Passwort erforderlich",
  authHeading: "Passwortgesch\xFCtzt",
  authDesc: "Gib das Passwort ein, um diese Datei freizuschalten und anzuzeigen.",
  authLabel: "Passwort",
  authPlaceholder: "Passwort eingeben",
  authSubmit: "Datei entsperren",
  authWrongPassword: "Falsches Passwort. Bitte erneut versuchen.",
  poweredBy: "Powered by CF Drop"
};

// src/worker/i18n/en.ts
var en = {
  statusActiveBadge: "Edge Delivery Active",
  rootDesc: "BYOA static file delivery worker is running on Cloudflare Edge. Open a shared file URL directly to access it.",
  notFoundTitle: "404 Not Found",
  notFoundDesc: "The requested file does not exist or has been deleted.",
  missingBodyDesc: "The file payload could not be found in storage.",
  expiredTitle: "Link Expired",
  expiredDesc: "This shared link has expired and is no longer accessible.",
  configErrorTitle: "Configuration Error",
  configErrorDesc: "AUTH_SECRET is not configured on this worker. Please redeploy with cfdrop deploy.",
  authPageTitle: "Password Required",
  authHeading: "Password Protected",
  authDesc: "Enter the access password to unlock and view this file.",
  authLabel: "Password",
  authPlaceholder: "Enter access password",
  authSubmit: "Unlock File",
  authWrongPassword: "Incorrect password. Please try again.",
  poweredBy: "Powered by CF Drop"
};

// src/worker/i18n/es.ts
var es = {
  statusActiveBadge: "Entrega en el borde activa",
  rootDesc: "El Worker de archivos est\xE1ticos BYOA est\xE1 activo en Cloudflare Edge. Abre directamente una URL compartida.",
  notFoundTitle: "404 No encontrado",
  notFoundDesc: "El archivo solicitado no existe o fue eliminado.",
  missingBodyDesc: "No se encontr\xF3 el contenido del archivo en el almacenamiento.",
  expiredTitle: "Enlace expirado",
  expiredDesc: "Este enlace compartido ha expirado y ya no est\xE1 disponible.",
  configErrorTitle: "Error de configuraci\xF3n",
  configErrorDesc: "AUTH_SECRET no est\xE1 configurado. Vuelve a desplegar con cfdrop deploy.",
  authPageTitle: "Contrase\xF1a requerida",
  authHeading: "Protegido con contrase\xF1a",
  authDesc: "Introduce la contrase\xF1a para desbloquear y abrir este archivo.",
  authLabel: "Contrase\xF1a",
  authPlaceholder: "Introduce la contrase\xF1a",
  authSubmit: "Desbloquear archivo",
  authWrongPassword: "Contrase\xF1a incorrecta. Int\xE9ntalo de nuevo.",
  poweredBy: "Powered by CF Drop"
};

// src/worker/i18n/fr.ts
var fr = {
  statusActiveBadge: "Diffusion Edge active",
  rootDesc: "Le Worker de fichiers statiques BYOA est actif sur Cloudflare Edge. Ouvrez directement une URL partag\xE9e.",
  notFoundTitle: "404 Introuvable",
  notFoundDesc: "Le fichier demand\xE9 n'existe pas ou a \xE9t\xE9 supprim\xE9.",
  missingBodyDesc: "Le contenu du fichier est introuvable dans le stockage.",
  expiredTitle: "Lien expir\xE9",
  expiredDesc: "Ce lien partag\xE9 a expir\xE9 et n'est plus accessible.",
  configErrorTitle: "Erreur de configuration",
  configErrorDesc: "AUTH_SECRET n'est pas configur\xE9. Veuillez red\xE9ployer avec cfdrop deploy.",
  authPageTitle: "Mot de passe requis",
  authHeading: "Prot\xE9g\xE9 par mot de passe",
  authDesc: "Saisissez le mot de passe pour d\xE9verrouiller et consulter ce fichier.",
  authLabel: "Mot de passe",
  authPlaceholder: "Saisir le mot de passe",
  authSubmit: "D\xE9verrouiller le fichier",
  authWrongPassword: "Mot de passe incorrect. Veuillez r\xE9essayer.",
  poweredBy: "Powered by CF Drop"
};

// src/worker/i18n/ja.ts
var ja = {
  statusActiveBadge: "\u30A8\u30C3\u30B8\u914D\u4FE1\u7A3C\u50CD\u4E2D",
  rootDesc: "BYOA \u9759\u7684\u30D5\u30A1\u30A4\u30EB\u914D\u4FE1 Worker \u304C Cloudflare Edge \u4E0A\u3067\u7A3C\u50CD\u4E2D\u3067\u3059\u3002\u5171\u6709\u3055\u308C\u305F\u30D5\u30A1\u30A4\u30EBURL\u3078\u76F4\u63A5\u30A2\u30AF\u30BB\u30B9\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
  notFoundTitle: "404 Not Found",
  notFoundDesc: "\u6307\u5B9A\u3055\u308C\u305F\u30D5\u30A1\u30A4\u30EB\u306F\u5B58\u5728\u3057\u306A\u3044\u304B\u3001\u524A\u9664\u3055\u308C\u307E\u3057\u305F\u3002",
  missingBodyDesc: "\u30D5\u30A1\u30A4\u30EB\u672C\u4F53\u304C\u30B9\u30C8\u30EC\u30FC\u30B8\u304B\u3089\u898B\u3064\u304B\u308A\u307E\u305B\u3093\u3067\u3057\u305F\u3002",
  expiredTitle: "\u30EA\u30F3\u30AF\u306E\u6709\u52B9\u671F\u9650\u304C\u5207\u308C\u307E\u3057\u305F",
  expiredDesc: "\u3053\u306E\u5171\u6709\u30EA\u30F3\u30AF\u306F\u6709\u52B9\u671F\u9650\u3092\u904E\u304E\u305F\u305F\u3081\u3001\u30D5\u30A1\u30A4\u30EB\u3078\u30A2\u30AF\u30BB\u30B9\u3067\u304D\u307E\u305B\u3093\u3002",
  configErrorTitle: "\u8A2D\u5B9A\u30A8\u30E9\u30FC",
  configErrorDesc: "Worker \u306E AUTH_SECRET \u304C\u8A2D\u5B9A\u3055\u308C\u3066\u3044\u307E\u305B\u3093\u3002cfdrop deploy \u3067\u518D\u30C7\u30D7\u30ED\u30A4\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
  authPageTitle: "\u30D1\u30B9\u30EF\u30FC\u30C9\u8A8D\u8A3C",
  authHeading: "\u30D1\u30B9\u30EF\u30FC\u30C9\u3067\u4FDD\u8B77\u3055\u308C\u3066\u3044\u307E\u3059",
  authDesc: "\u3053\u306E\u30D5\u30A1\u30A4\u30EB\u3092\u958B\u3044\u3066\u95B2\u89A7\u3059\u308B\u306B\u306F\u30D1\u30B9\u30EF\u30FC\u30C9\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
  authLabel: "\u30D1\u30B9\u30EF\u30FC\u30C9",
  authPlaceholder: "\u95B2\u89A7\u7528\u30D1\u30B9\u30EF\u30FC\u30C9\u3092\u5165\u529B",
  authSubmit: "\u8A8D\u8A3C\u3057\u3066\u30D5\u30A1\u30A4\u30EB\u3092\u958B\u304F",
  authWrongPassword: "\u30D1\u30B9\u30EF\u30FC\u30C9\u304C\u6B63\u3057\u304F\u3042\u308A\u307E\u305B\u3093\u3002\u3082\u3046\u4E00\u5EA6\u304A\u8A66\u3057\u304F\u3060\u3055\u3044\u3002",
  poweredBy: "Powered by CF Drop"
};

// src/worker/i18n/ko.ts
var ko = {
  statusActiveBadge: "\uC5E3\uC9C0 \uBC30\uD3EC \uC2E4\uD589 \uC911",
  rootDesc: "BYOA \uC815\uC801 \uD30C\uC77C \uBC30\uD3EC Worker\uAC00 Cloudflare Edge\uC5D0\uC11C \uC2E4\uD589 \uC911\uC785\uB2C8\uB2E4. \uACF5\uC720\uB41C \uD30C\uC77C URL\uB85C \uC9C1\uC811 \uC811\uC18D\uD574 \uC8FC\uC138\uC694.",
  notFoundTitle: "404 \uCC3E\uC744 \uC218 \uC5C6\uC74C",
  notFoundDesc: "\uC694\uCCAD\uD55C \uD30C\uC77C\uC774 \uC874\uC7AC\uD558\uC9C0 \uC54A\uAC70\uB098 \uC0AD\uC81C\uB418\uC5C8\uC2B5\uB2C8\uB2E4.",
  missingBodyDesc: "\uC2A4\uD1A0\uB9AC\uC9C0\uC5D0\uC11C \uD30C\uC77C \uBCF8\uBB38\uC744 \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.",
  expiredTitle: "\uB9C1\uD06C\uAC00 \uB9CC\uB8CC\uB418\uC5C8\uC2B5\uB2C8\uB2E4",
  expiredDesc: "\uC774 \uACF5\uC720 \uB9C1\uD06C\uB294 \uC720\uD6A8 \uAE30\uAC04\uC774 \uC9C0\uB098 \uB354 \uC774\uC0C1 \uC811\uADFC\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.",
  configErrorTitle: "\uC124\uC815 \uC624\uB958",
  configErrorDesc: "Worker\uC5D0 AUTH_SECRET\uC774 \uC124\uC815\uB418\uC9C0 \uC54A\uC558\uC2B5\uB2C8\uB2E4. cfdrop deploy\uB85C \uB2E4\uC2DC \uBC30\uD3EC\uD574 \uC8FC\uC138\uC694.",
  authPageTitle: "\uBE44\uBC00\uBC88\uD638 \uC778\uC99D",
  authHeading: "\uBE44\uBC00\uBC88\uD638\uB85C \uBCF4\uD638\uB41C \uD30C\uC77C",
  authDesc: "\uC774 \uD30C\uC77C\uC744 \uC5F4\uB78C\uD558\uB824\uBA74 \uC811\uADFC \uBE44\uBC00\uBC88\uD638\uB97C \uC785\uB825\uD558\uC138\uC694.",
  authLabel: "\uBE44\uBC00\uBC88\uD638",
  authPlaceholder: "\uC811\uADFC \uBE44\uBC00\uBC88\uD638 \uC785\uB825",
  authSubmit: "\uC778\uC99D\uD558\uACE0 \uD30C\uC77C \uC5F4\uAE30",
  authWrongPassword: "\uBE44\uBC00\uBC88\uD638\uAC00 \uC62C\uBC14\uB974\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4. \uB2E4\uC2DC \uC2DC\uB3C4\uD574 \uC8FC\uC138\uC694.",
  poweredBy: "Powered by CF Drop"
};

// src/worker/i18n/zh.ts
var zh = {
  statusActiveBadge: "\u8FB9\u7F18\u5206\u53D1\u8FD0\u884C\u4E2D",
  rootDesc: "BYOA \u9759\u6001\u6587\u4EF6\u5206\u53D1 Worker \u6B63\u5728 Cloudflare Edge \u4E0A\u8FD0\u884C\u3002\u8BF7\u76F4\u63A5\u6253\u5F00\u5206\u4EAB\u7684\u6587\u4EF6\u94FE\u63A5\u3002",
  notFoundTitle: "404 \u672A\u627E\u5230",
  notFoundDesc: "\u8BF7\u6C42\u7684\u6587\u4EF6\u4E0D\u5B58\u5728\u6216\u5DF2\u88AB\u5220\u9664\u3002",
  missingBodyDesc: "\u5728\u5B58\u50A8\u4E2D\u627E\u4E0D\u5230\u8BE5\u6587\u4EF6\u5185\u5BB9\u3002",
  expiredTitle: "\u94FE\u63A5\u5DF2\u8FC7\u671F",
  expiredDesc: "\u6B64\u5206\u4EAB\u94FE\u63A5\u5DF2\u8D85\u8FC7\u6709\u6548\u671F\uFF0C\u65E0\u6CD5\u518D\u8BBF\u95EE\u8BE5\u6587\u4EF6\u3002",
  configErrorTitle: "\u914D\u7F6E\u9519\u8BEF",
  configErrorDesc: "Worker \u672A\u914D\u7F6E AUTH_SECRET\uFF0C\u8BF7\u4F7F\u7528 cfdrop deploy \u91CD\u65B0\u90E8\u7F72\u3002",
  authPageTitle: "\u9700\u8981\u5BC6\u7801",
  authHeading: "\u6B64\u6587\u4EF6\u53D7\u5BC6\u7801\u4FDD\u62A4",
  authDesc: "\u8BF7\u8F93\u5165\u8BBF\u95EE\u5BC6\u7801\u4EE5\u89E3\u9501\u5E76\u67E5\u770B\u6B64\u6587\u4EF6\u3002",
  authLabel: "\u5BC6\u7801",
  authPlaceholder: "\u8F93\u5165\u8BBF\u95EE\u5BC6\u7801",
  authSubmit: "\u9A8C\u8BC1\u5E76\u6253\u5F00\u6587\u4EF6",
  authWrongPassword: "\u5BC6\u7801\u4E0D\u6B63\u786E\uFF0C\u8BF7\u91CD\u8BD5\u3002",
  poweredBy: "Powered by CF Drop"
};

// src/worker/i18n/index.ts
var WORKER_CATALOGS = {
  en,
  ja,
  zh,
  ko,
  es,
  fr,
  de
};
function resolveWorkerLocale(acceptLanguage, defaultLang) {
  const fallback = normalizeLocale(defaultLang, DEFAULT_LOCALE);
  const lang = parseAcceptLanguage(acceptLanguage, fallback);
  return { lang, strings: WORKER_CATALOGS[lang] };
}

// src/worker/pages.ts
var BRAND_LOGO_SVG = `<svg width="24" height="24" viewBox="0 0 1024 1024" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M241.5,769.04h511.43c87.58.27,158.8-70.52,159.07-158.1.26-87-69.61-157.96-156.59-159.05,4.38-104.28-76.6-192.37-180.88-196.75-83.93-3.53-160.12,48.77-186.99,128.36-63.31-20.07-130.91,14.97-150.98,78.29-4.98,15.69-6.68,32.24-5,48.62-71.32,5.5-124.67,67.77-119.17,139.08,5.2,67.46,61.45,119.54,129.11,119.55ZM511.09,414.86c34.36,50.22,92.51,130.83,92.51,183.69s-41.42,92.51-92.51,92.51-92.51-41.42-92.51-92.51,58.15-133.48,92.51-183.69Z"/></svg>`;
var TONE_ICONS = {
  active: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
  lock: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  expired: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  missing: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="9.5" x2="14.5" y1="12.5" y2="17.5"/><line x1="14.5" x2="9.5" y1="12.5" y2="17.5"/></svg>`,
  error: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" x2="12" y1="9" y2="13"/><line x1="12" x2="12.01" y1="17" y2="17"/></svg>`
};
var FILE_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>`;
function escapeHtml(input) {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function formatEdgeBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}
function shortMimeLabel(contentType, fileName) {
  const dot = fileName.lastIndexOf(".");
  if (dot >= 0 && dot < fileName.length - 1) {
    const ext = fileName.slice(dot + 1).toUpperCase();
    if (ext.length <= 6) return ext;
  }
  const base = (contentType.split(";")[0] ?? "").split("/")[1] ?? "FILE";
  return base.replace(/^x-/, "").toUpperCase().slice(0, 8) || "FILE";
}
function htmlResponse(html, status, extraHeaders) {
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    Pragma: "no-cache",
    Vary: "Accept-Language",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"
  });
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new Response(html, { status, headers });
}
function renderLayout(options) {
  const { lang, pageTitle, siteTitle, poweredBy, tone, bodyHtml } = options;
  const fullTitle = pageTitle === siteTitle ? siteTitle : `${pageTitle} \u2014 ${siteTitle}`;
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(fullTitle)}</title>
  <style>
    :root {
      color-scheme: dark light;
      --bg-canvas: #090b10;
      --bg-glow: rgba(244, 125, 32, 0.11);
      --bg-glow-secondary: rgba(56, 189, 248, 0.05);
      --bg-surface: #121722;
      --bg-elevated: #171e2c;
      --bg-input: #0c1018;
      --border-subtle: rgba(148, 163, 184, 0.14);
      --border-default: rgba(148, 163, 184, 0.24);
      --surface-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.06);
      --text-primary: #f1f5f9;
      --text-secondary: #94a3b8;
      --text-muted: #64748b;
      --accent: #f47d20;
      --accent-hover: #fb923c;
      --accent-soft: rgba(244, 125, 32, 0.14);
      --accent-border: rgba(244, 125, 32, 0.36);
      --success: #22c55e;
      --success-soft: rgba(34, 197, 94, 0.14);
      --success-border: rgba(34, 197, 94, 0.34);
      --warning: #f59e0b;
      --warning-soft: rgba(245, 158, 11, 0.14);
      --warning-border: rgba(245, 158, 11, 0.36);
      --danger: #ef4444;
      --danger-soft: rgba(239, 68, 68, 0.13);
      --danger-border: rgba(239, 68, 68, 0.36);
      --danger-text: #fca5a5;
      --focus-ring: 0 0 0 3px rgba(244, 125, 32, 0.28);
      --shadow: 0 24px 60px rgba(0, 0, 0, 0.55), 0 4px 16px rgba(0, 0, 0, 0.35);
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg-canvas: #f6f8fb;
        --bg-glow: rgba(244, 125, 32, 0.09);
        --bg-glow-secondary: rgba(14, 165, 233, 0.05);
        --bg-surface: #ffffff;
        --bg-elevated: #f8fafc;
        --bg-input: #ffffff;
        --border-subtle: #e2e8f0;
        --border-default: #cbd5e1;
        --surface-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.9);
        --text-primary: #0f172a;
        --text-secondary: #475569;
        --text-muted: #64748b;
        --accent: #ea580c;
        --accent-hover: #f47d20;
        --accent-soft: rgba(234, 88, 12, 0.1);
        --accent-border: rgba(234, 88, 12, 0.3);
        --success: #16a34a;
        --success-soft: rgba(22, 163, 74, 0.1);
        --success-border: rgba(22, 163, 74, 0.28);
        --warning: #d97706;
        --warning-soft: rgba(217, 119, 6, 0.1);
        --warning-border: rgba(217, 119, 6, 0.28);
        --danger: #dc2626;
        --danger-soft: rgba(220, 38, 38, 0.08);
        --danger-border: rgba(220, 38, 38, 0.28);
        --danger-text: #dc2626;
        --focus-ring: 0 0 0 3px rgba(234, 88, 12, 0.2);
        --shadow: 0 20px 50px rgba(15, 23, 42, 0.09), 0 2px 10px rgba(15, 23, 42, 0.04);
      }
    }
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif;
      font-size: 14px;
      line-height: 1.55;
      background-color: var(--bg-canvas);
      background-image:
        radial-gradient(640px circle at 50% 0%, var(--bg-glow), transparent 70%),
        radial-gradient(520px circle at 85% 95%, var(--bg-glow-secondary), transparent 70%);
      color: var(--text-primary);
      padding: 28px 20px;
      -webkit-font-smoothing: antialiased;
    }
    .shell { width: 100%; max-width: 432px; }
    .brand {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 9px;
      margin-bottom: 18px;
      color: var(--text-primary);
      font-weight: 700;
      font-size: 15px;
      letter-spacing: -0.02em;
    }
    .brand-logo { color: #f47d20; display: inline-flex; }
    .card {
      width: 100%;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 20px;
      padding: 30px 28px;
      box-shadow: var(--shadow), var(--surface-highlight);
    }
    .icon-badge {
      width: 46px;
      height: 46px;
      border-radius: 13px;
      display: grid;
      place-items: center;
      margin-bottom: 18px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      color: var(--text-secondary);
    }
    .icon-badge[data-tone="active"] {
      background: var(--success-soft);
      border-color: var(--success-border);
      color: var(--success);
    }
    .icon-badge[data-tone="lock"] {
      background: var(--accent-soft);
      border-color: var(--accent-border);
      color: var(--accent);
    }
    .icon-badge[data-tone="expired"] {
      background: var(--warning-soft);
      border-color: var(--warning-border);
      color: var(--warning);
    }
    .icon-badge[data-tone="error"] {
      background: var(--danger-soft);
      border-color: var(--danger-border);
      color: var(--danger);
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 600;
      background: var(--success-soft);
      border: 1px solid var(--success-border);
      color: var(--success);
      margin-bottom: 12px;
    }
    .status-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: var(--text-primary);
      text-wrap: balance;
    }
    p {
      margin: 0 0 20px;
      font-size: 13.75px;
      color: var(--text-secondary);
      line-height: 1.58;
      text-wrap: pretty;
      line-break: strict;
      word-break: auto-phrase;
    }
    p:last-child { margin-bottom: 0; }
    .file-card {
      display: flex;
      align-items: center;
      gap: 12px;
      background: var(--bg-elevated);
      border: 1px solid var(--border-subtle);
      padding: 11px 13px;
      border-radius: 12px;
      margin-bottom: 20px;
    }
    .file-icon {
      width: 36px;
      height: 36px;
      border-radius: 9px;
      background: var(--accent-soft);
      color: var(--accent);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .file-details { min-width: 0; flex: 1; }
    .file-name {
      font-weight: 600;
      font-size: 13.5px;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .file-sub {
      display: flex;
      align-items: center;
      gap: 7px;
      margin-top: 2px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11.5px;
      color: var(--text-muted);
    }
    .mime-pill {
      padding: 1px 6px;
      border-radius: 5px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      color: var(--text-secondary);
      font-weight: 600;
      font-size: 10.5px;
    }
    label {
      display: block;
      font-size: 12.5px;
      font-weight: 600;
      margin-bottom: 7px;
      color: var(--text-primary);
    }
    input[type="password"] {
      width: 100%;
      padding: 10px 13px;
      border-radius: 10px;
      border: 1px solid var(--border-default);
      background: var(--bg-input);
      color: var(--text-primary);
      font-family: inherit;
      font-size: 14px;
      margin-bottom: 14px;
      transition: border-color 150ms ease, box-shadow 150ms ease;
    }
    input[type="password"]::placeholder { color: var(--text-muted); }
    input[type="password"]:focus {
      outline: none;
      border-color: var(--accent);
      box-shadow: var(--focus-ring);
    }
    button[type="submit"] {
      width: 100%;
      padding: 11px 16px;
      border: none;
      border-radius: 10px;
      background: linear-gradient(180deg, #f68b2c 0%, #ea6a12 100%);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24), 0 2px 8px rgba(234, 106, 18, 0.28);
      color: #ffffff;
      font-family: inherit;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
      transition: filter 150ms ease, transform 120ms ease;
    }
    button[type="submit"]:hover { filter: brightness(1.06); }
    button[type="submit"]:active { transform: translateY(0.5px); }
    .error {
      background: var(--danger-soft);
      border: 1px solid var(--danger-border);
      color: var(--danger-text);
      padding: 10px 12px;
      border-radius: 10px;
      font-size: 13px;
      margin-bottom: 15px;
    }
    .footer {
      margin-top: 18px;
      text-align: center;
      font-size: 12px;
      color: var(--text-muted);
    }
  </style>
</head>
<body>
  <div class="shell">
    <div class="brand">
      <span class="brand-logo">${BRAND_LOGO_SVG}</span>
      <span>${escapeHtml(siteTitle)}</span>
    </div>
    <main class="card">
      <div class="icon-badge" data-tone="${escapeHtml(tone)}">${TONE_ICONS[tone]}</div>
      ${bodyHtml}
    </main>
    <footer class="footer">${escapeHtml(poweredBy)}</footer>
  </div>
</body>
</html>`;
}
function renderPasswordForm(lang, strings, siteTitle, meta, errorMessage) {
  const errorBanner = errorMessage ? `<div class="error" role="alert">${escapeHtml(errorMessage)}</div>` : "";
  const mimeBadge = shortMimeLabel(meta.contentType, meta.fileName);
  const formattedSize = formatEdgeBytes(meta.size);
  return renderLayout({
    lang,
    pageTitle: strings.authPageTitle,
    siteTitle,
    poweredBy: strings.poweredBy,
    tone: "lock",
    bodyHtml: `<h1>${escapeHtml(strings.authHeading)}</h1>
      <p>${escapeHtml(strings.authDesc)}</p>
      <div class="file-card">
        <div class="file-icon">${FILE_ICON_SVG}</div>
        <div class="file-details">
          <div class="file-name" title="${escapeHtml(meta.fileName)}">${escapeHtml(meta.fileName)}</div>
          <div class="file-sub">
            <span class="mime-pill">${escapeHtml(mimeBadge)}</span>
            <span>${escapeHtml(formattedSize)}</span>
          </div>
        </div>
      </div>
      ${errorBanner}
      <form method="POST" action="${escapeHtml(buildCookiePath(meta.slug))}">
        <label for="password">${escapeHtml(strings.authLabel)}</label>
        <input id="password" name="password" type="password" placeholder="${escapeHtml(strings.authPlaceholder)}" required autofocus autocomplete="current-password" />
        <button type="submit">${escapeHtml(strings.authSubmit)}</button>
      </form>`
  });
}
function renderStatusPage(options) {
  const {
    lang,
    siteTitle,
    heading,
    description,
    poweredBy,
    tone = "missing",
    activeBadgeText
  } = options;
  const pillHtml = activeBadgeText ? `<div class="status-pill"><span class="status-dot"></span>${escapeHtml(activeBadgeText)}</div>` : "";
  return renderLayout({
    lang,
    pageTitle: heading,
    siteTitle,
    poweredBy,
    tone,
    bodyHtml: `${pillHtml}
      <h1>${escapeHtml(heading)}</h1>
      <p>${escapeHtml(description)}</p>`
  });
}

// src/worker/tracker.ts
function generateShortId() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function recordAccess(env, request, meta) {
  const now = /* @__PURE__ */ new Date();
  const country = request.cf?.country ?? request.headers.get("CF-IPCountry") ?? "XX";
  const region = request.cf?.region ?? void 0;
  const colo = request.cf?.colo ?? void 0;
  const userAgent = request.headers.get("User-Agent")?.slice(0, 256) ?? void 0;
  const referer = request.headers.get("Referer")?.slice(0, 512) ?? void 0;
  const event = {
    accessedAt: now.toISOString(),
    slug: meta.slug,
    method: request.method,
    country,
    ...region ? { region } : {},
    ...colo ? { colo } : {},
    ...userAgent ? { userAgent } : {},
    ...referer ? { referer } : {}
  };
  const eventKey = `${KV_PREFIX.TRACK_EVENT}${meta.slug}:${now.getTime()}-${generateShortId()}`;
  await env.META_KV.put(eventKey, JSON.stringify(event), {
    expirationTtl: DEFAULTS.TRACK_EVENT_TTL_SECONDS
  });
  const summaryKey = `${KV_PREFIX.TRACK_SUMMARY}${meta.slug}`;
  const existing = await env.META_KV.get(summaryKey, "json");
  const countries = existing?.countries ? { ...existing.countries } : {};
  countries[country] = (countries[country] ?? 0) + 1;
  const recent = [event, ...existing?.recent ?? []].slice(
    0,
    DEFAULTS.TRACK_SUMMARY_RECENT_LIMIT
  );
  const summary = {
    slug: meta.slug,
    totalViews: (existing?.totalViews ?? 0) + 1,
    lastAccessedAt: event.accessedAt,
    countries,
    recent
  };
  await env.META_KV.put(summaryKey, JSON.stringify(summary));
}

// src/worker/index.ts
function buildContentDisposition(fileName, forceDownload) {
  const disposition = forceDownload ? "attachment" : "inline";
  const safeAscii = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  const encodedUtf8 = encodeURIComponent(fileName);
  return `${disposition}; filename="${safeAscii}"; filename*=UTF-8''${encodedUtf8}`;
}
function extractSlug(pathname) {
  const trimmed = pathname.replace(/^\/+/, "").replace(/\/+$/, "");
  if (!trimmed) {
    return null;
  }
  try {
    return trimmed.split("/").map((seg) => decodeURIComponent(seg)).join("/");
  } catch {
    return null;
  }
}
function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch || !etag) return false;
  const trimmed = ifNoneMatch.trim();
  if (trimmed === "*") return true;
  const normTarget = etag.replace(/^W\//, "").trim();
  return trimmed.split(",").map((item) => item.trim().replace(/^W\//, "")).includes(normTarget);
}
var index_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const siteTitle = env.SITE_TITLE || DEFAULTS.SITE_TITLE;
    const { lang, strings } = resolveWorkerLocale(
      request.headers.get("Accept-Language"),
      env.DEFAULT_LANG
    );
    if (url.pathname === "/_health") {
      return new Response(
        JSON.stringify({
          ok: true,
          service: APP_NAME,
          version: DEFAULTS.GATEWAY_VERSION
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store"
          }
        }
      );
    }
    if (url.pathname === "/" || url.pathname === "") {
      return htmlResponse(
        renderStatusPage({
          lang,
          siteTitle,
          heading: siteTitle,
          description: strings.rootDesc,
          poweredBy: strings.poweredBy,
          tone: "active",
          activeBadgeText: strings.statusActiveBadge
        }),
        200
      );
    }
    if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD, POST", "Cache-Control": "no-store" }
      });
    }
    const slug = extractSlug(url.pathname);
    if (!slug) {
      return htmlResponse(
        renderStatusPage({
          lang,
          siteTitle,
          heading: strings.notFoundTitle,
          description: strings.notFoundDesc,
          poweredBy: strings.poweredBy,
          tone: "missing"
        }),
        404
      );
    }
    const meta = await env.META_KV.get(`${KV_PREFIX.META}${slug}`, "json");
    if (!meta) {
      return htmlResponse(
        renderStatusPage({
          lang,
          siteTitle,
          heading: strings.notFoundTitle,
          description: strings.notFoundDesc,
          poweredBy: strings.poweredBy,
          tone: "missing"
        }),
        404
      );
    }
    if (meta.expiresAt) {
      const expiresMs = Date.parse(meta.expiresAt);
      if (!Number.isNaN(expiresMs) && Date.now() >= expiresMs) {
        const expiredStatus = env.EXPIRED_STATUS_CODE === "410" ? 410 : 404;
        return htmlResponse(
          renderStatusPage({
            lang,
            siteTitle,
            heading: strings.expiredTitle,
            description: strings.expiredDesc,
            poweredBy: strings.poweredBy,
            tone: "expired"
          }),
          expiredStatus
        );
      }
    }
    const isPasswordProtected = Boolean(meta.passwordHash);
    if (isPasswordProtected && meta.passwordHash) {
      if (!env.AUTH_SECRET) {
        return htmlResponse(
          renderStatusPage({
            lang,
            siteTitle,
            heading: strings.configErrorTitle,
            description: strings.configErrorDesc,
            poweredBy: strings.poweredBy,
            tone: "error"
          }),
          500
        );
      }
      if (request.method === "POST") {
        let submittedPassword = "";
        const contentType = request.headers.get("Content-Type") ?? "";
        if (contentType.includes("application/json")) {
          try {
            const body = await request.json();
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
        const isValid = submittedPassword.length > 0 && await verifyPassword(submittedPassword, meta.passwordHash);
        if (!isValid) {
          return htmlResponse(
            renderPasswordForm(lang, strings, siteTitle, meta, strings.authWrongPassword),
            401
          );
        }
        const token = await createAuthToken(
          env.AUTH_SECRET,
          meta.slug,
          meta.passwordHash,
          DEFAULTS.AUTH_COOKIE_TTL_SECONDS
        );
        const cookieAttributes = [
          `${DEFAULTS.COOKIE_NAME}=${token}`,
          `Path=${buildCookiePath(meta.slug)}`,
          `Max-Age=${DEFAULTS.AUTH_COOKIE_TTL_SECONDS}`,
          "HttpOnly",
          "SameSite=Lax"
        ];
        if (url.protocol === "https:") {
          cookieAttributes.push("Secure");
        }
        return new Response(null, {
          status: 303,
          headers: {
            Location: `${buildCookiePath(meta.slug)}${url.search}`,
            "Set-Cookie": cookieAttributes.join("; "),
            "Cache-Control": "private, no-store",
            Pragma: "no-cache"
          }
        });
      }
      const cookies = parseCookies(request.headers.get("Cookie"));
      const authCookie = cookies[DEFAULTS.COOKIE_NAME] ?? cookies[DEFAULTS.LEGACY_COOKIE_NAME];
      const isAuthenticated = typeof authCookie === "string" && await verifyAuthToken(env.AUTH_SECRET, authCookie, meta.slug, meta.passwordHash);
      if (!isAuthenticated) {
        return htmlResponse(renderPasswordForm(lang, strings, siteTitle, meta), 401);
      }
    } else if (request.method === "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" }
      });
    }
    let payloadBody = null;
    let contentLength = meta.size;
    let etag;
    if (meta.storage === "kv") {
      const blobKey = meta.kvBlobKey || `${KV_PREFIX.BLOB}${meta.slug}`;
      if (request.method === "HEAD") {
        payloadBody = null;
      } else {
        const buffer = await env.META_KV.get(blobKey, "arrayBuffer");
        if (!buffer) {
          return htmlResponse(
            renderStatusPage({
              lang,
              siteTitle,
              heading: strings.notFoundTitle,
              description: strings.missingBodyDesc,
              poweredBy: strings.poweredBy,
              tone: "missing"
            }),
            404
          );
        }
        payloadBody = buffer;
        contentLength = buffer.byteLength;
      }
    } else {
      if (!env.FILES_BUCKET) {
        return htmlResponse(
          renderStatusPage({
            lang,
            siteTitle,
            heading: strings.notFoundTitle,
            description: strings.missingBodyDesc,
            poweredBy: strings.poweredBy,
            tone: "missing"
          }),
          404
        );
      }
      const r2Object = request.method === "HEAD" ? await env.FILES_BUCKET.head(meta.r2Key) : await env.FILES_BUCKET.get(meta.r2Key);
      if (!r2Object) {
        return htmlResponse(
          renderStatusPage({
            lang,
            siteTitle,
            heading: strings.notFoundTitle,
            description: strings.missingBodyDesc,
            poweredBy: strings.poweredBy,
            tone: "missing"
          }),
          404
        );
      }
      contentLength = r2Object.size ?? meta.size;
      etag = r2Object.httpEtag;
      payloadBody = request.method === "HEAD" ? null : "body" in r2Object ? r2Object.body : null;
    }
    const forceDownload = url.searchParams.get("dl") === "1" || url.searchParams.get("download") === "1";
    const headers = new Headers();
    headers.set("Content-Type", meta.contentType || "application/octet-stream");
    headers.set("Content-Disposition", buildContentDisposition(meta.fileName, forceDownload));
    headers.set("X-Content-Type-Options", "nosniff");
    if (etag) {
      headers.set("ETag", etag);
    }
    if (isPasswordProtected) {
      headers.set("Cache-Control", "private, no-store");
      headers.set("Pragma", "no-cache");
      headers.set("Vary", "Cookie");
    } else {
      headers.set("Cache-Control", meta.cacheControl || DEFAULTS.CACHE_CONTROL);
    }
    if (!isPasswordProtected && etagMatches(request.headers.get("If-None-Match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
    headers.set("Content-Length", String(contentLength));
    if (meta.trackingEnabled && request.method === "GET") {
      ctx.waitUntil(
        recordAccess(env, request, meta).catch(() => {
        })
      );
    }
    return new Response(payloadBody, {
      status: 200,
      headers
    });
  }
};
export default index_default;

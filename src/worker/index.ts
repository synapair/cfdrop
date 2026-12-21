/**
 * CF Drop Edge Worker (`cfdrop` — Cloudflare Workers ES Module).
 *
 * Responsibilities:
 * 1. Resolve file metadata from Workers KV (`meta:<slug>`)
 * 2. Enforce expiration timestamps (returns 404/410 + localized expired HTML page)
 * 3. Enforce password protection (PBKDF2-SHA256 verification + HMAC-SHA256 signed HttpOnly cookie
 *    + forced `Cache-Control: private, no-store`)
 * 4. Stream file payloads from R2 or Workers KV fallback with MIME type, ETag (`304 Not Modified`),
 *    optional `?dl=1` attachment download, and Cache-Control headers
 * 5. Record lightweight access logs asynchronously via `ctx.waitUntil` when tracking is enabled
 */

import { APP_NAME, DEFAULTS } from "../shared/constants.ts";
import { KV_PREFIX } from "../shared/types.ts";
import type { FileMetadata } from "../shared/types.ts";
import {
  buildCookiePath,
  createAuthToken,
  parseCookies,
  verifyAuthToken,
  verifyPassword,
} from "./auth.ts";
import { resolveWorkerLocale } from "./i18n/index.ts";
import { htmlResponse, renderPasswordForm, renderStatusPage } from "./pages.ts";
import { recordAccess } from "./tracker.ts";
import type { ExecutionContextLike, WorkerEnv, WorkersRequest } from "./types.ts";

export type { GatewayEnv, WorkerEnv } from "./types.ts";

function buildContentDisposition(fileName: string, forceDownload: boolean): string {
  const disposition = forceDownload ? "attachment" : "inline";
  const safeAscii = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  const encodedUtf8 = encodeURIComponent(fileName);
  return `${disposition}; filename="${safeAscii}"; filename*=UTF-8''${encodedUtf8}`;
}

/** Content types a browser may execute scripts in when they are opened directly. */
function isActiveContentType(contentType: string | undefined): boolean {
  const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  return (
    type === "" ||
    type === "text/html" ||
    type === "image/svg+xml" ||
    type === "text/xml" ||
    type === "application/xml" ||
    type.endsWith("+xml") ||
    type === "application/xhtml+xml" ||
    type === "text/xsl" ||
    type === "multipart/x-mixed-replace"
  );
}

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

function etagMatches(ifNoneMatch: string | null, etag: string | undefined): boolean {
  if (!ifNoneMatch || !etag) return false;
  const trimmed = ifNoneMatch.trim();
  if (trimmed === "*") return true;
  const normTarget = etag.replace(/^W\//, "").trim();
  return trimmed
    .split(",")
    .map((item) => item.trim().replace(/^W\//, ""))
    .includes(normTarget);
}

export default {
  async fetch(
    request: WorkersRequest,
    env: WorkerEnv,
    ctx: ExecutionContextLike,
  ): Promise<Response> {
    const url = new URL(request.url);
    const siteTitle = env.SITE_TITLE || DEFAULTS.SITE_TITLE;
    const { lang, strings } = resolveWorkerLocale(
      request.headers.get("Accept-Language"),
      env.DEFAULT_LANG,
    );

    // Built-in health endpoint for CLI / Desktop / Web diagnostics
    if (url.pathname === "/_health") {
      return new Response(
        JSON.stringify({
          ok: true,
          service: APP_NAME,
          version: DEFAULTS.GATEWAY_VERSION,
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

    // Root path (never exposes or lists uploaded files)
    if (url.pathname === "/" || url.pathname === "") {
      return htmlResponse(
        renderStatusPage({
          lang,
          siteTitle,
          heading: siteTitle,
          description: strings.rootDesc,
          poweredBy: strings.poweredBy,
          madeBy: strings.madeBy,
          tone: "active",
          activeBadgeText: strings.statusActiveBadge,
        }),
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
        renderStatusPage({
          lang,
          siteTitle,
          heading: strings.notFoundTitle,
          description: strings.notFoundDesc,
          poweredBy: strings.poweredBy,
          madeBy: strings.madeBy,
          tone: "missing",
        }),
        404,
      );
    }

    // 1. Fetch metadata from Workers KV
    const meta = await env.META_KV.get<FileMetadata>(`${KV_PREFIX.META}${slug}`, "json");
    if (!meta) {
      return htmlResponse(
        renderStatusPage({
          lang,
          siteTitle,
          heading: strings.notFoundTitle,
          description: strings.notFoundDesc,
          poweredBy: strings.poweredBy,
          madeBy: strings.madeBy,
          tone: "missing",
        }),
        404,
      );
    }

    // 2. Expiration check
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
            madeBy: strings.madeBy,
            tone: "expired",
          }),
          expiredStatus,
        );
      }
    }

    // 3. Password protection check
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
            madeBy: strings.madeBy,
            tone: "error",
          }),
          500,
        );
      }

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
          (await verifyPassword(submittedPassword, meta.passwordHash));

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
          DEFAULTS.AUTH_COOKIE_TTL_SECONDS,
        );

        const cookieAttributes = [
          `${DEFAULTS.COOKIE_NAME}=${token}`,
          `Path=${buildCookiePath(meta.slug)}`,
          `Max-Age=${DEFAULTS.AUTH_COOKIE_TTL_SECONDS}`,
          "HttpOnly",
          "SameSite=Lax",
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
            Pragma: "no-cache",
          },
        });
      }

      // Verify signed auth cookie (supports canonical `cfdrop_auth` and legacy `cf_drop_auth`)
      const cookies = parseCookies(request.headers.get("Cookie"));
      const authCookie = cookies[DEFAULTS.COOKIE_NAME] ?? cookies[DEFAULTS.LEGACY_COOKIE_NAME];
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
              madeBy: strings.madeBy,
              tone: "missing",
            }),
            404,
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
            madeBy: strings.madeBy,
            tone: "missing",
          }),
          404,
        );
      }

      const r2Object =
        request.method === "HEAD"
          ? await env.FILES_BUCKET.head(meta.r2Key)
          : await env.FILES_BUCKET.get(meta.r2Key);

      if (!r2Object) {
        return htmlResponse(
          renderStatusPage({
            lang,
            siteTitle,
            heading: strings.notFoundTitle,
            description: strings.missingBodyDesc,
            poweredBy: strings.poweredBy,
            madeBy: strings.madeBy,
            tone: "missing",
          }),
          404,
        );
      }

      contentLength = r2Object.size ?? meta.size;
      etag = r2Object.httpEtag;
      payloadBody =
        request.method === "HEAD"
          ? null
          : "body" in r2Object
            ? (r2Object.body as BodyInit | null)
            : null;
    }

    // 5. Build response headers with Cache-Control and conditional ETag support
    const forceDownload =
      url.searchParams.get("dl") === "1" || url.searchParams.get("download") === "1";

    const headers = new Headers();
    headers.set("Content-Type", meta.contentType || "application/octet-stream");
    headers.set("Content-Disposition", buildContentDisposition(meta.fileName, forceDownload));
    headers.set("X-Content-Type-Options", "nosniff");
    // Links are shared with people, not search engines.
    headers.set("X-Robots-Tag", "noindex, nofollow");
    // Uploaded files are untrusted. Rendered inline, an HTML or SVG file would run its scripts on
    // this origin, next to the password unlock pages. Such types get a sandbox (opaque origin,
    // no scripts or forms); other types are left alone so PDFs and media keep their viewers.
    if (isActiveContentType(meta.contentType)) {
      headers.set(
        "Content-Security-Policy",
        "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
      );
    }
    headers.set("X-Frame-Options", "DENY");
    headers.set("Referrer-Policy", "no-referrer");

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

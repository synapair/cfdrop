import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hashPassword } from "../src/shared/crypto.ts";
import { KV_PREFIX } from "../src/shared/types.ts";
import type { FileMetadata, TrackerSummary } from "../src/shared/types.ts";
import type {
  ExecutionContextLike,
  KVNamespaceLike,
  R2BucketLike,
  WorkersRequest,
} from "../src/worker/cf-types.ts";
import gateway from "../src/worker/gateway.ts";
import type { GatewayEnv } from "../src/worker/gateway.ts";
import { WORKER_CATALOGS } from "../src/worker/i18n/index.ts";
import { renderStatusPage } from "../src/worker/pages.ts";

class InMemoryKV implements KVNamespaceLike {
  store = new Map<string, Uint8Array>();

  async get(key: string, type?: "text"): Promise<string | null>;
  async get<T = unknown>(key: string, type: "json"): Promise<T | null>;
  async get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
  async get(key: string, type?: "text" | "json" | "arrayBuffer"): Promise<unknown> {
    const val = this.store.get(key) ?? null;
    if (val === null) return null;
    if (type === "arrayBuffer") {
      const copy = new Uint8Array(val.byteLength);
      copy.set(val);
      return copy.buffer;
    }
    const text = new TextDecoder().decode(val);
    return type === "json" ? JSON.parse(text) : text;
  }

  async put(key: string, value: string | ArrayBuffer | ArrayBufferView): Promise<void> {
    if (typeof value === "string") {
      this.store.set(key, new TextEncoder().encode(value));
    } else if (value instanceof ArrayBuffer) {
      this.store.set(key, new Uint8Array(value));
    } else {
      this.store.set(key, new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    }
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string }>; list_complete: boolean }> {
    const prefix = options?.prefix ?? "";
    const keys = [...this.store.keys()]
      .filter((k) => k.startsWith(prefix))
      .map((name) => ({ name }));
    return { keys, list_complete: true };
  }
}

class InMemoryR2 implements R2BucketLike {
  objects = new Map<string, { data: Uint8Array; etag: string }>();

  putSync(key: string, data: string | Uint8Array): void {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    this.objects.set(key, { data: bytes, etag: `"etag-${key}"` });
  }

  async get(key: string) {
    const entry = this.objects.get(key);
    if (!entry) return null;
    return {
      key,
      size: entry.data.byteLength,
      etag: entry.etag,
      httpEtag: entry.etag,
      body: entry.data,
      async arrayBuffer(): Promise<ArrayBuffer> {
        const copy = new Uint8Array(entry.data.byteLength);
        copy.set(entry.data);
        return copy.buffer;
      },
    };
  }

  async head(key: string) {
    const entry = this.objects.get(key);
    if (!entry) return null;
    return {
      key,
      size: entry.data.byteLength,
      etag: entry.etag,
      httpEtag: entry.etag,
    };
  }
}

function createTestEnv(): {
  env: GatewayEnv;
  kv: InMemoryKV;
  r2: InMemoryR2;
  ctx: ExecutionContextLike;
  flushWaitUntil: () => Promise<void>;
} {
  const kv = new InMemoryKV();
  const r2 = new InMemoryR2();
  const pending: Promise<unknown>[] = [];
  const ctx: ExecutionContextLike = {
    waitUntil(p) {
      pending.push(p);
    },
  };
  const env: GatewayEnv = {
    META_KV: kv,
    FILES_BUCKET: r2,
    AUTH_SECRET: "test-hmac-secret-key-at-least-32-bytes-long",
    SITE_TITLE: "TestDrop",
  };
  return {
    env,
    kv,
    r2,
    ctx,
    flushWaitUntil: async () => {
      await Promise.all(pending);
    },
  };
}

function makeRequest(
  url: string,
  init?: RequestInit,
  cf?: WorkersRequest["cf"],
): WorkersRequest {
  const req = new Request(url, init) as WorkersRequest;
  if (cf) {
    Object.defineProperty(req, "cf", { value: cf, enumerable: true });
  }
  return req;
}

describe("worker/gateway", () => {
  it("responds to /_health and returns 404 for unknown slugs", async () => {
    const { env, ctx } = createTestEnv();

    const healthRes = await gateway.fetch(makeRequest("https://drop.workers.dev/_health"), env, ctx);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; service: string };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.service, "cfdrop");

    const missingRes = await gateway.fetch(makeRequest("https://drop.workers.dev/nope"), env, ctx);
    assert.equal(missingRes.status, 404);
    assert.equal(missingRes.headers.get("Cache-Control"), "private, no-store");
  });

  it("serves public files from R2 with proper Content-Type and Cache-Control", async () => {
    const { env, kv, r2, ctx } = createTestEnv();

    const meta: FileMetadata = {
      slug: "hello",
      r2Key: "files/hello/hello.txt",
      fileName: "hello.txt",
      contentType: "text/plain; charset=utf-8",
      size: 13,
      cacheControl: "public, max-age=86400",
      trackingEnabled: false,
      createdAt: new Date().toISOString(),
    };
    await kv.put(`${KV_PREFIX.META}hello`, JSON.stringify(meta));
    r2.putSync(meta.r2Key, "Hello, world!");

    const res = await gateway.fetch(makeRequest("https://drop.workers.dev/hello"), env, ctx);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "text/plain; charset=utf-8");
    assert.equal(res.headers.get("Cache-Control"), "public, max-age=86400");
    const etag = res.headers.get("ETag");
    assert.ok(etag);
    assert.equal(await res.text(), "Hello, world!");

    // Conditional request with matching If-None-Match returns 304 Not Modified
    const cachedRes = await gateway.fetch(
      makeRequest("https://drop.workers.dev/hello", {
        headers: { "If-None-Match": etag },
      }),
      env,
      ctx,
    );
    assert.equal(cachedRes.status, 304);

    // ?dl=1 forces Content-Disposition: attachment
    const dlRes = await gateway.fetch(
      makeRequest("https://drop.workers.dev/hello?dl=1"),
      env,
      ctx,
    );
    assert.equal(dlRes.status, 200);
    assert.match(dlRes.headers.get("Content-Disposition") ?? "", /^attachment;/);

    const headRes = await gateway.fetch(
      makeRequest("https://drop.workers.dev/hello", { method: "HEAD" }),
      env,
      ctx,
    );
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get("Content-Length"), "13");
    assert.equal(await headRes.text(), "");
  });

  it("sandboxes uploaded HTML and SVG but leaves other types viewable", async () => {
    const { env, kv, r2, ctx } = createTestEnv();
    const put = async (slug: string, fileName: string, contentType: string) => {
      const meta: FileMetadata = {
        slug,
        r2Key: `files/${slug}/${fileName}`,
        fileName,
        contentType,
        size: 5,
        cacheControl: "public, max-age=60",
        trackingEnabled: false,
        createdAt: new Date().toISOString(),
      };
      await kv.put(`${KV_PREFIX.META}${slug}`, JSON.stringify(meta));
      r2.putSync(meta.r2Key, "<b>x</b>");
    };
    await put("page", "page.html", "text/html; charset=utf-8");
    await put("pic", "pic.svg", "image/svg+xml");
    await put("doc", "doc.pdf", "application/pdf");

    for (const slug of ["page", "pic"]) {
      const res = await gateway.fetch(makeRequest(`https://drop.workers.dev/${slug}`), env, ctx);
      assert.match(res.headers.get("Content-Security-Policy") ?? "", /^sandbox;/, slug);
    }
    const pdf = await gateway.fetch(makeRequest("https://drop.workers.dev/doc"), env, ctx);
    assert.equal(pdf.headers.get("Content-Security-Policy"), null);
    assert.equal(pdf.headers.get("X-Content-Type-Options"), "nosniff");
  });

  it("blocks expired files with 404 (or 410) and expired HTML", async () => {
    const { env, kv, r2, ctx } = createTestEnv();

    const meta: FileMetadata = {
      slug: "expired-doc",
      r2Key: "files/expired-doc/a.txt",
      fileName: "a.txt",
      contentType: "text/plain",
      size: 4,
      cacheControl: "public, max-age=3600",
      expiresAt: "2020-01-01T00:00:00.000Z",
      trackingEnabled: false,
      createdAt: "2019-12-01T00:00:00.000Z",
    };
    await kv.put(`${KV_PREFIX.META}expired-doc`, JSON.stringify(meta));
    r2.putSync(meta.r2Key, "data");

    const res = await gateway.fetch(makeRequest("https://drop.workers.dev/expired-doc"), env, ctx);
    assert.equal(res.status, 404);
    assert.match(await res.text(), /Link Expired/);

    // Verify Accept-Language negotiation renders Japanese when requested
    const resJa = await gateway.fetch(
      makeRequest("https://drop.workers.dev/expired-doc", {
        headers: { "Accept-Language": "ja-JP,ja;q=0.9,en;q=0.8" },
      }),
      env,
      ctx,
    );
    assert.equal(resJa.status, 404);
    const jaHtml = await resJa.text();
    assert.match(jaHtml, /<html lang="ja">/);
    assert.ok(jaHtml.includes(WORKER_CATALOGS.ja.expiredTitle));

    env.EXPIRED_STATUS_CODE = "410";
    const res410 = await gateway.fetch(makeRequest("https://drop.workers.dev/expired-doc"), env, ctx);
    assert.equal(res410.status, 410);
  });

  it("enforces password auth via PBKDF2 + signed HttpOnly cookie and forces private, no-store", async () => {
    const { env, kv, r2, ctx } = createTestEnv();

    const passwordHash = await hashPassword("correct-horse-battery");
    const meta: FileMetadata = {
      slug: "secret/doc",
      r2Key: "files/secret/doc/secret.txt",
      fileName: "secret.txt",
      contentType: "text/plain; charset=utf-8",
      size: 10,
      cacheControl: "public, max-age=86400", // Should be overridden to private, no-store!
      passwordHash,
      trackingEnabled: false,
      createdAt: new Date().toISOString(),
    };
    await kv.put(`${KV_PREFIX.META}${meta.slug}`, JSON.stringify(meta));
    r2.putSync(meta.r2Key, "TOP SECRET");

    // 1. Unauthenticated GET renders password form
    const formRes = await gateway.fetch(
      makeRequest("https://drop.workers.dev/secret/doc"),
      env,
      ctx,
    );
    assert.equal(formRes.status, 401);
    assert.equal(formRes.headers.get("Cache-Control"), "private, no-store");
    assert.match(await formRes.text(), /type="password"/);

    // 2. Wrong password rejected (English default)
    const badPost = await gateway.fetch(
      makeRequest("https://drop.workers.dev/secret/doc", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "password=wrong",
      }),
      env,
      ctx,
    );
    assert.equal(badPost.status, 401);
    assert.match(await badPost.text(), /Incorrect password/);

    // 3. Correct password issues signed HttpOnly Secure cookie & 303 redirect
    const okPost = await gateway.fetch(
      makeRequest("https://drop.workers.dev/secret/doc", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "password=correct-horse-battery",
      }),
      env,
      ctx,
    );
    assert.equal(okPost.status, 303);
    assert.equal(okPost.headers.get("Location"), "/secret/doc");
    const setCookie = okPost.headers.get("Set-Cookie") ?? "";
    assert.match(setCookie, /cfdrop_auth=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /Secure/);
    assert.match(setCookie, /SameSite=Lax/);
    const cookiePair = setCookie.split(";")[0]!;
    const cookieToken = cookiePair.slice("cfdrop_auth=".length);

    // 4. Subsequent GET with cookie succeeds and enforces `Cache-Control: private, no-store`
    const fileRes = await gateway.fetch(
      makeRequest("https://drop.workers.dev/secret/doc", {
        headers: { Cookie: cookiePair },
      }),
      env,
      ctx,
    );
    assert.equal(fileRes.status, 200);
    assert.equal(fileRes.headers.get("Cache-Control"), "private, no-store");
    assert.equal(await fileRes.text(), "TOP SECRET");

    // 4b. Legacy `cf_drop_auth` cookie name remains accepted seamlessly
    const legacyRes = await gateway.fetch(
      makeRequest("https://drop.workers.dev/secret/doc", {
        headers: { Cookie: `cf_drop_auth=${cookieToken}` },
      }),
      env,
      ctx,
    );
    assert.equal(legacyRes.status, 200);

    // 5. Same cookie cannot unlock a different password-protected slug
    const otherMeta: FileMetadata = {
      ...meta,
      slug: "other-secret",
      r2Key: "files/other-secret/other.txt",
    };
    await kv.put(`${KV_PREFIX.META}${otherMeta.slug}`, JSON.stringify(otherMeta));
    r2.putSync(otherMeta.r2Key, "OTHER");

    const crossSlugRes = await gateway.fetch(
      makeRequest("https://drop.workers.dev/other-secret", {
        headers: { Cookie: cookiePair },
      }),
      env,
      ctx,
    );
    assert.equal(crossSlugRes.status, 401);

    // 6. Rotating file's password invalidates old cookie automatically
    meta.passwordHash = await hashPassword("new-password-2026");
    await kv.put(`${KV_PREFIX.META}${meta.slug}`, JSON.stringify(meta));
    const invalidatedRes = await gateway.fetch(
      makeRequest("https://drop.workers.dev/secret/doc", {
        headers: { Cookie: cookiePair },
      }),
      env,
      ctx,
    );
    assert.equal(invalidatedRes.status, 401);
  });

  it("records lightweight access tracker logs in KV via waitUntil", async () => {
    const { env, kv, r2, ctx, flushWaitUntil } = createTestEnv();

    const meta: FileMetadata = {
      slug: "tracked-file",
      r2Key: "files/tracked-file/note.md",
      fileName: "note.md",
      contentType: "text/markdown; charset=utf-8",
      size: 6,
      cacheControl: "no-store",
      trackingEnabled: true,
      createdAt: new Date().toISOString(),
    };
    await kv.put(`${KV_PREFIX.META}${meta.slug}`, JSON.stringify(meta));
    r2.putSync(meta.r2Key, "# Note");

    const res = await gateway.fetch(
      makeRequest(
        "https://drop.workers.dev/tracked-file",
        {
          headers: {
            "User-Agent": "Mozilla/5.0 TestBrowser",
            Referer: "https://example.com/share",
          },
        },
        { country: "JP", region: "Tokyo", colo: "NRT" },
      ),
      env,
      ctx,
    );
    assert.equal(res.status, 200);
    await flushWaitUntil();

    const summary = await kv.get<TrackerSummary>(
      `${KV_PREFIX.TRACK_SUMMARY}tracked-file`,
      "json",
    );
    assert.ok(summary);
    assert.equal(summary.totalViews, 1);
    assert.equal(summary.countries.JP, 1);
    assert.equal(summary.recent.length, 1);
    assert.equal(summary.recent[0]?.region, "Tokyo");
    assert.equal(summary.recent[0]?.userAgent, "Mozilla/5.0 TestBrowser");
    assert.equal(summary.recent[0]?.referer, "https://example.com/share");

    const eventKeys = await kv.list({ prefix: `${KV_PREFIX.TRACK_EVENT}tracked-file:` });
    assert.equal(eventKeys.keys.length, 1);
  });

  it("serves files stored in Workers KV fallback mode even without an R2 binding", async () => {
    const { env, kv, ctx } = createTestEnv();
    env.FILES_BUCKET = undefined;

    const payload = new TextEncoder().encode("Served directly from Workers KV!");
    const meta: FileMetadata = {
      slug: "kv-note",
      storage: "kv",
      r2Key: "files/kv-note/note.txt",
      kvBlobKey: `${KV_PREFIX.BLOB}kv-note`,
      fileName: "note.txt",
      contentType: "text/plain; charset=utf-8",
      size: payload.byteLength,
      cacheControl: "public, max-age=3600",
      trackingEnabled: false,
      createdAt: new Date().toISOString(),
    };
    await kv.put(`${KV_PREFIX.META}kv-note`, JSON.stringify(meta));
    await kv.put(meta.kvBlobKey!, payload);

    const res = await gateway.fetch(makeRequest("https://drop.workers.dev/kv-note"), env, ctx);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "text/plain; charset=utf-8");
    assert.equal(res.headers.get("Cache-Control"), "public, max-age=3600");
    assert.equal(await res.text(), "Served directly from Workers KV!");

    const headRes = await gateway.fetch(
      makeRequest("https://drop.workers.dev/kv-note", { method: "HEAD" }),
      env,
      ctx,
    );
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get("Content-Length"), String(payload.byteLength));
  });
});

describe("worker/pages footer", () => {
  it("credits the author and links the project in the page footer", () => {
    const html = renderStatusPage({
      lang: "ja",
      siteTitle: "CF Drop",
      heading: "404",
      description: "x",
      poweredBy: WORKER_CATALOGS.ja.poweredBy,
      madeBy: WORKER_CATALOGS.ja.madeBy,
    });
    const footer = html.slice(html.indexOf('<footer class="footer">'));
    assert.match(footer, /href="https:\/\/synapair\.com"[^>]*>Synapair<\/a>/);
    assert.match(footer, /href="https:\/\/github\.com\/synapair\/cfdrop"/);
    assert.ok(footer.includes(WORKER_CATALOGS.ja.madeBy));
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AppUploadResponse, HostedFilesResult, RuntimeInfo } from "../src/shared/index.ts";
import { SUPPORTED_LOCALES } from "../src/shared/i18n.ts";
import { ABOUT } from "../src/web/i18n/about.ts";
import { localeFromPath, pathForLocale, renderPage } from "../src/web/seo.ts";
import { createHostedWebHandler } from "../src/web/worker.ts";

describe("web/worker stateless Cloudflare Workers backend", () => {
  it("serves static assets, enforces same-origin CSRF, and handles stateless upload/list/delete", async () => {
    const kvStore = new Map<string, string>();
    const r2Store = new Map<string, Uint8Array>();

    const mockFetch: typeof fetch = async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.endsWith("/workers/subdomain") && method === "GET") {
        return Response.json({ success: true, result: { subdomain: "hosted-demo" } });
      }
      if (url.endsWith("/workers/scripts") && method === "GET") {
        return Response.json({ success: true, result: [{ id: "cfdrop" }] });
      }
      if (url.includes("/workers/scripts/cfdrop") && method === "GET") {
        return new Response("export default {}", { status: 200 });
      }
      if (url.includes("/storage/kv/namespaces?per_page=100") && method === "GET") {
        return Response.json({ success: true, result: [{ id: "kv-hosted", title: "cfdrop" }] });
      }
      if (url.endsWith("/r2/buckets") && method === "GET") {
        return Response.json({ success: true, result: { buckets: [{ name: "cfdrop" }] } });
      }
      if (url.includes("/r2/buckets/cfdrop/objects/") && method === "PUT") {
        const key = decodeURIComponent(url.split("/objects/")[1]!);
        r2Store.set(key, new Uint8Array(init?.body as Uint8Array));
        return Response.json({ success: true, result: {} });
      }
      if (url.includes("/r2/buckets/cfdrop/objects/") && method === "DELETE") {
        const key = decodeURIComponent(url.split("/objects/")[1]!);
        r2Store.delete(key);
        return Response.json({ success: true, result: {} });
      }
      if (url.includes("/storage/kv/namespaces/kv-hosted/values/") && method === "PUT") {
        const key = decodeURIComponent(url.split("/values/")[1]!.split("?")[0]!);
        kvStore.set(key, String(init?.body ?? ""));
        return Response.json({ success: true, result: {} });
      }
      if (url.includes("/storage/kv/namespaces/kv-hosted/values/") && method === "GET") {
        const key = decodeURIComponent(url.split("/values/")[1]!);
        if (!kvStore.has(key)) return new Response("Not Found", { status: 404 });
        return new Response(kvStore.get(key)!, { status: 200 });
      }
      if (url.includes("/storage/kv/namespaces/kv-hosted/values/") && method === "DELETE") {
        const key = decodeURIComponent(url.split("/values/")[1]!);
        kvStore.delete(key);
        return Response.json({ success: true, result: {} });
      }
      if (url.includes("/storage/kv/namespaces/kv-hosted/keys") && method === "GET") {
        const parsed = new URL(url);
        const prefix = parsed.searchParams.get("prefix") ?? "";
        const keys = [...kvStore.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((name) => ({ name }));
        return Response.json({ success: true, result: keys });
      }
      return Response.json({ success: false, errors: [{ code: 404, message: url }] }, { status: 404 });
    };

    const handler = createHostedWebHandler({ fetchImpl: mockFetch });
    const env = {
      ASSETS: {
        fetch: async () => new Response("<html>SPA</html>", { status: 200 }),
      },
    };

    // 1. Static SPA fallback delegates to ASSETS
    const spaRes = await handler(new Request("https://cfdrop-web.workers.dev/"), env);
    assert.equal(spaRes.status, 200);
    assert.equal(await spaRes.text(), "<html>SPA</html>");

    // 2. Runtime endpoint advertises hosted mode
    const rtRes = await handler(new Request("https://cfdrop-web.workers.dev/api/runtime"), env);
    assert.equal(rtRes.status, 200);
    const rt = (await rtRes.json()) as RuntimeInfo;
    assert.equal(rt.platform, "web");
    assert.equal(rt.hosted, true);

    // 3. Reject cross-origin CSRF requests
    const badOrigin = await handler(
      new Request("https://cfdrop-web.workers.dev/api/workers", {
        headers: { Origin: "https://evil.example" },
      }),
      env,
    );
    assert.equal(badOrigin.status, 403);

    const authHeaders = {
      Origin: "https://cfdrop-web.workers.dev",
      "X-cfdrop-Account-Id": "acc-hosted",
      "X-cfdrop-Api-Token": "tok-hosted-1234",
      "X-cfdrop-Config": encodeURIComponent(JSON.stringify({ workerName: "cfdrop" })),
    };

    // 4. Streaming NDJSON upload
    const uploadRes = await handler(
      new Request("https://cfdrop-web.workers.dev/api/upload", {
        method: "POST",
        headers: {
          ...authHeaders,
          "Content-Type": "application/octet-stream",
          "X-cfdrop-Meta": encodeURIComponent(
            JSON.stringify({
              fileName: "demo.txt",
              workerName: "cfdrop",
              slug: "web/demo.txt",
              cache: "1h",
              track: false,
            }),
          ),
        },
        body: new TextEncoder().encode("Hello from Workers Web!"),
      }),
      env,
    );
    assert.equal(uploadRes.status, 200);
    const frames = (await uploadRes.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const resultFrame = frames.find((f) => f.type === "result") as { data: AppUploadResponse };
    assert.equal(resultFrame.data.publicUrl, "https://cfdrop.hosted-demo.workers.dev/web/demo.txt");
    assert.equal(r2Store.size, 1);

    // 5. List hosted files
    const listRes = await handler(
      new Request("https://cfdrop-web.workers.dev/api/files", { headers: authHeaders }),
      env,
    );
    assert.equal(listRes.status, 200);
    const listed = (await listRes.json()) as HostedFilesResult;
    assert.equal(listed.files.length, 1);
    assert.equal(listed.files[0]?.slug, "web/demo.txt");

    // 6. Delete hosted file
    const delRes = await handler(
      new Request("https://cfdrop-web.workers.dev/api/files?slug=web%2Fdemo.txt", {
        method: "DELETE",
        headers: authHeaders,
      }),
      env,
    );
    assert.equal(delRes.status, 200);
    const delData = (await delRes.json()) as { deleted: boolean };
    assert.equal(delData.deleted, true);
    assert.equal(r2Store.size, 0);
  });

  it("handles stateless OAuth Device Flow start, poll, refresh, and revoke", async () => {
    let pollAttempt = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/.well-known/openid-configuration")) {
        return Response.json({
          device_authorization_endpoint: "https://dash.cloudflare.com/oauth2/device/auth",
          token_endpoint: "https://dash.cloudflare.com/oauth2/token",
          userinfo_endpoint: "https://dash.cloudflare.com/oauth2/userinfo",
          revocation_endpoint: "https://dash.cloudflare.com/oauth2/revoke",
        });
      }
      if (url.endsWith("/oauth2/device/auth")) {
        return Response.json({
          device_code: "dev-code-web",
          user_code: "ABCD-1234",
          verification_uri: "https://dash.cloudflare.com/oauth2/device",
          expires_in: 600,
          interval: 5,
        });
      }
      if (url.endsWith("/oauth2/token")) {
        const body = new URLSearchParams(String(init?.body ?? ""));
        if (body.get("grant_type") === "refresh_token") {
          return Response.json({
            access_token: "fresh-web-token",
            refresh_token: "fresh-web-refresh",
            expires_in: 3600,
          });
        }
        pollAttempt++;
        if (pollAttempt === 1) {
          return Response.json({ error: "authorization_pending" }, { status: 400 });
        }
        return Response.json({
          access_token: "web-oauth-access",
          refresh_token: "web-oauth-refresh",
          expires_in: 3600,
        });
      }
      if (url.endsWith("/oauth2/userinfo")) {
        return Response.json({ email: "webuser@example.com" });
      }
      if (url.includes("/accounts?per_page=50")) {
        return Response.json({
          success: true,
          result: [{ id: "acc-auto-1", name: "My Account" }],
        });
      }
      if (url.endsWith("/oauth2/revoke")) {
        return new Response(null, { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const handler = createHostedWebHandler({ fetchImpl: mockFetch });
    const env = {};
    const headers = {
      Origin: "https://cfdrop-web.workers.dev",
      "Content-Type": "application/json",
    };

    const startRes = await handler(
      new Request("https://cfdrop-web.workers.dev/api/auth/oauth/device/start", {
        method: "POST",
        headers,
        body: "{}",
      }),
      env,
    );
    assert.equal(startRes.status, 200);
    const started = (await startRes.json()) as { sessionId: string; userCode: string };
    assert.equal(started.sessionId, "dev-code-web");
    assert.equal(started.userCode, "ABCD-1234");

    const poll1 = await handler(
      new Request("https://cfdrop-web.workers.dev/api/auth/oauth/device/poll", {
        method: "POST",
        headers,
        body: JSON.stringify({ deviceCode: started.sessionId }),
      }),
      env,
    );
    assert.equal(((await poll1.json()) as { status: string }).status, "pending");

    const poll2 = await handler(
      new Request("https://cfdrop-web.workers.dev/api/auth/oauth/device/poll", {
        method: "POST",
        headers,
        body: JSON.stringify({ deviceCode: started.sessionId }),
      }),
      env,
    );
    const completed = (await poll2.json()) as {
      status: string;
      tokens: { accessToken: string; userEmail: string };
      accounts: Array<{ id: string }>;
    };
    assert.equal(completed.status, "completed");
    assert.equal(completed.tokens.accessToken, "web-oauth-access");
    assert.equal(completed.tokens.userEmail, "webuser@example.com");
    assert.equal(completed.accounts[0]?.id, "acc-auto-1");

    const refreshRes = await handler(
      new Request("https://cfdrop-web.workers.dev/api/auth/oauth/refresh", {
        method: "POST",
        headers,
        body: JSON.stringify({ refreshToken: "web-oauth-refresh" }),
      }),
      env,
    );
    assert.equal(refreshRes.status, 200);
    assert.equal(((await refreshRes.json()) as { accessToken: string }).accessToken, "fresh-web-token");

    const revokeRes = await handler(
      new Request("https://cfdrop-web.workers.dev/api/auth/oauth/revoke", {
        method: "POST",
        headers,
        body: JSON.stringify({ token: "fresh-web-refresh" }),
      }),
      env,
    );
    assert.equal(revokeRes.status, 200);
  });

  it("handles stateless Browser PKCE config, cross-site redirect callback, and token exchange", async () => {
    const mockFetch: typeof fetch = async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/.well-known/openid-configuration")) {
        return Response.json({
          authorization_endpoint: "https://dash.cloudflare.com/oauth2/auth",
          token_endpoint: "https://dash.cloudflare.com/oauth2/token",
          userinfo_endpoint: "https://dash.cloudflare.com/oauth2/userinfo",
        });
      }
      if (url.endsWith("/oauth2/token")) {
        const body = new URLSearchParams(String(init?.body ?? ""));
        assert.equal(body.get("grant_type"), "authorization_code");
        assert.equal(body.get("code"), "pkce-code-123");
        assert.equal(body.get("code_verifier"), "verifier-xyz");
        return Response.json({
          access_token: "pkce-access-token",
          refresh_token: "pkce-refresh-token",
          expires_in: 3600,
        });
      }
      if (url.endsWith("/oauth2/userinfo")) {
        return Response.json({ email: "pkce@example.com" });
      }
      if (url.includes("/accounts?per_page=50")) {
        return Response.json({
          success: true,
          result: [{ id: "acc-pkce-1", name: "PKCE Account" }],
        });
      }
      return new Response("Not Found", { status: 404 });
    };

    const handler = createHostedWebHandler({ fetchImpl: mockFetch });
    const env = {};

    const cfgRes = await handler(
      new Request("https://cfdrop-web.workers.dev/api/auth/oauth/pkce/config"),
      env,
    );
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as {
      clientId: string;
      authorizationEndpoint: string;
      redirectUri: string;
    };
    assert.equal(cfg.redirectUri, "https://cfdrop-web.workers.dev/api/auth/oauth/callback");
    assert.equal(cfg.authorizationEndpoint, "https://dash.cloudflare.com/oauth2/auth");

    // Top-level OAuth redirect from dash.cloudflare.com arrives with Sec-Fetch-Site: cross-site
    const cbRes = await handler(
      new Request(
        "https://cfdrop-web.workers.dev/api/auth/oauth/callback?code=pkce-code-123&state=st-999",
        { headers: { "Sec-Fetch-Site": "cross-site" } },
      ),
      env,
    );
    assert.equal(cbRes.status, 200);
    const cbHtml = await cbRes.text();
    assert.match(cbHtml, /cfdrop-oauth-callback/);
    assert.match(cbHtml, /pkce-code-123/);

    const exRes = await handler(
      new Request("https://cfdrop-web.workers.dev/api/auth/oauth/exchange", {
        method: "POST",
        headers: {
          Origin: "https://cfdrop-web.workers.dev",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code: "pkce-code-123",
          codeVerifier: "verifier-xyz",
          redirectUri: cfg.redirectUri,
        }),
      }),
      env,
    );
    assert.equal(exRes.status, 200);
    const exchanged = (await exRes.json()) as {
      tokens: { accessToken: string; userEmail: string };
      accounts: Array<{ id: string }>;
    };
    assert.equal(exchanged.tokens.accessToken, "pkce-access-token");
    assert.equal(exchanged.tokens.userEmail, "pkce@example.com");
    assert.equal(exchanged.accounts[0]?.id, "acc-pkce-1");
  });
});

describe("web/worker link previews", () => {
  it("makes og:image and og:url absolute and adds security headers to pages", async () => {
    const html =
      '<meta property="og:url" content="/" /><meta property="og:image" content="/og-image.png" />';
    const env = {
      ASSETS: {
        fetch: async () =>
          new Response(html, {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }),
      },
    };
    const handler = createHostedWebHandler();

    const home = await (await handler(new Request("https://drop.example.com/"), env)).text();
    assert.ok(home.includes('og:url" content="https://drop.example.com/"'));
    assert.ok(home.includes('og:image" content="https://drop.example.com/og-image.png"'));

    const res = await handler(new Request("https://drop.example.com/settings"), env);
    assert.ok(
      (await res.text()).includes('og:image" content="https://drop.example.com/og-image.png"'),
    );
    assert.equal(res.headers.get("X-Frame-Options"), "DENY");
    assert.match(res.headers.get("Content-Security-Policy") ?? "", /frame-ancestors 'none'/);
  });
});

describe("web/worker search engines", () => {
  const template =
    '<html lang="en"><head><!-- seo:head --></head><body><!-- seo:body --></body></html>';
  const assets = {
    fetch: async (request: Request) => {
      const { pathname } = new URL(request.url);
      const locale = pathname === "/" ? "en" : localeFromPath(pathname);
      if (!locale || pathname !== pathForLocale(locale)) return new Response(null, { status: 404 });
      return new Response(renderPage(template, locale), {
        headers: { "Content-Type": "text/html" },
      });
    },
  };
  const get = (url: string) => createHostedWebHandler()(new Request(url), { ASSETS: assets });

  it("gives every language its own title, canonical URL, and hreflang links", async () => {
    const titles = new Set<string>();
    for (const locale of SUPPORTED_LOCALES) {
      const url = `https://drop.example.com${pathForLocale(locale)}`;
      const res = await get(url);
      const html = await res.text();
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("X-Robots-Tag"), null);
      assert.ok(html.includes(`<html lang="${locale}"`));
      assert.ok(html.includes(`<link rel="canonical" href="${url}" />`));
      assert.equal(html.match(/hreflang="[^"]+" href="https:\/\/drop\.example\.com\//g)?.length, 8);
      assert.ok(html.includes(ABOUT[locale].heading));
      titles.add(/<title>(.*?)<\/title>/.exec(html)?.[1] ?? "");

      const json = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1] ?? "";
      const data = JSON.parse(json) as { "@graph": Array<{ url: string }> };
      assert.deepEqual(
        data["@graph"].map((entry) => entry.url),
        ["https://drop.example.com/", url],
      );
    }
    assert.equal(titles.size, SUPPORTED_LOCALES.length);
  });

  it("serves robots.txt and a sitemap for its own domain", async () => {
    const robots = await get("https://drop.example.com/robots.txt");
    assert.match(robots.headers.get("Content-Type") ?? "", /^text\/plain/);
    const rules = await robots.text();
    assert.ok(rules.includes("Sitemap: https://drop.example.com/sitemap.xml"));
    // The page needs /api/runtime to render, so crawlers must be able to load it.
    assert.ok(!rules.includes("Disallow"));

    const sitemap = await get("https://drop.example.com/sitemap.xml");
    assert.match(sitemap.headers.get("Content-Type") ?? "", /^application\/xml/);
    const xml = await sitemap.text();
    for (const locale of SUPPORTED_LOCALES) {
      assert.ok(xml.includes(`<loc>https://drop.example.com${pathForLocale(locale)}</loc>`));
    }
  });

  it("answers unknown addresses with 404 and keeps workers.dev copies unlisted", async () => {
    const page = await get("https://drop.example.com/nope");
    assert.equal(page.status, 404);
    assert.ok((await page.text()).includes("<html"));
    assert.ok(page.headers.get("Content-Security-Policy"));
    assert.equal((await get("https://drop.example.com/nope.js")).status, 404);

    const copy = await get("https://cfdrop-web.example.workers.dev/");
    assert.equal(copy.headers.get("X-Robots-Tag"), "noindex");
  });
});

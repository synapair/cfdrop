import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createWebApiServer } from "../src/web/server/index.ts";
import {
  CfDropCoreService,
  appendUploadHistory,
  clearUploadHistory,
  loadUploadHistory,
  removeUploadHistoryEntry,
} from "../src/core/index.ts";
import {
  APP_CATALOGS,
  SUPPORTED_LOCALES,
  buildPublicUrl,
  createAppTranslator,
  detectPreferredLocale,
  formatFileSize,
  generatePassphrase,
  isValidR2BucketName,
  isValidWorkerName,
  prepareUploadMetadata,
} from "../src/shared/index.ts";
import type { AppUploadResponse, SafeConfigSnapshot } from "../src/shared/index.ts";

function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{([a-zA-Z0-9_]+)\}/g) ?? [];
  return [...new Set(matches)].sort();
}

describe("shared/app-i18n catalogs", () => {
  it("ensures 100% key and placeholder parity across all 7 locales", () => {
    const base = APP_CATALOGS.en;
    const baseKeys = Object.keys(base).sort();

    for (const locale of SUPPORTED_LOCALES) {
      const catalog = APP_CATALOGS[locale];
      assert.ok(catalog, `Missing app catalog for ${locale}`);
      const keys = Object.keys(catalog).sort();
      assert.deepEqual(keys, baseKeys, `Key mismatch in app-i18n locale "${locale}"`);

      for (const key of baseKeys as Array<keyof typeof base>) {
        assert.ok(catalog[key].trim().length > 0, `Empty translation for ${locale}.${key}`);
        assert.deepEqual(
          extractPlaceholders(catalog[key]),
          extractPlaceholders(base[key]),
          `Placeholder mismatch for ${locale}.${key}`,
        );
      }
    }
  });

  it("defaults to English (en) and translates with interpolation", () => {
    const tDefault = createAppTranslator();
    assert.equal(tDefault("nav.upload"), "Upload");
    assert.equal(detectPreferredLocale(["pt-BR", "ja-JP", "en-US"]), "ja");
    assert.equal(detectPreferredLocale(["sv-SE"], "en"), "en");
    const tJa = createAppTranslator("ja");
    assert.match(tJa("openWith.bannerSingle", { fileName: "demo.pdf" }), /demo\.pdf/);
  });
});

describe("shared/upload-helpers", () => {
  it("prepares metadata, hashes passwords client-side, and enforces private no-store", async () => {
    const prepared = await prepareUploadMetadata({
      fileName: "report.pdf",
      size: 1024,
      slug: "/q4/report.pdf/",
      cache: "7d",
      expires: "24h",
      password: "super-secret-passphrase",
      track: true,
      defaultCache: "1h",
      defaultTrack: false,
    });

    assert.equal(prepared.slug, "q4/report.pdf");
    assert.equal(prepared.contentType, "application/pdf");
    assert.equal(prepared.cacheControl, "public, max-age=604800");
    assert.equal(prepared.effectiveCacheControl, "private, no-store");
    assert.ok(prepared.passwordHash?.startsWith("pbkdf2_sha256$"));
    assert.ok(prepared.expiresAt);
    assert.equal(prepared.trackingEnabled, true);

    assert.equal(
      buildPublicUrl("https://drop.example.workers.dev/", "q4/my report.pdf"),
      "https://drop.example.workers.dev/q4/my%20report.pdf",
    );
    assert.equal(isValidWorkerName("cfdrop"), true);
    assert.equal(isValidWorkerName("my-worker-1"), true);
    assert.equal(isValidWorkerName("-bad"), false);
    assert.equal(isValidWorkerName("bad-"), false);
    assert.equal(isValidWorkerName("Invalid_Name!"), false);
    assert.equal(isValidR2BucketName("cfdrop"), true);
    assert.equal(isValidR2BucketName("ab"), false);
    assert.equal(isValidR2BucketName("bad-"), false);
    assert.equal(formatFileSize(1536), "1.5 KB");
    assert.equal(generatePassphrase(16).length, 16);
  });
});

describe("core/history", () => {
  it("persists, deduplicates, removes, and clears upload history entries", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cfdrop-history-"));
    const historyPath = join(dir, "history.json");
    try {
      await appendUploadHistory(
        {
          id: "1",
          slug: "alpha",
          publicUrl: "https://w.example.workers.dev/alpha",
          workerName: "w",
          fileName: "a.txt",
          contentType: "text/plain",
          size: 10,
          storageBackend: "r2",
          cacheControl: "public, max-age=3600",
          effectiveCacheControl: "public, max-age=3600",
          passwordProtected: false,
          trackingEnabled: false,
          uploadedAt: new Date().toISOString(),
        },
        { filePath: historyPath },
      );

      await appendUploadHistory(
        {
          id: "2",
          slug: "alpha",
          publicUrl: "https://w.example.workers.dev/alpha",
          workerName: "w",
          fileName: "a-updated.txt",
          contentType: "text/plain",
          size: 20,
          storageBackend: "r2",
          cacheControl: "public, max-age=3600",
          effectiveCacheControl: "public, max-age=3600",
          passwordProtected: true,
          trackingEnabled: true,
          uploadedAt: new Date().toISOString(),
        },
        { filePath: historyPath },
      );

      const loaded = await loadUploadHistory(historyPath);
      assert.equal(loaded.length, 1);
      assert.equal(loaded[0]!.fileName, "a-updated.txt");

      await removeUploadHistoryEntry("alpha", { filePath: historyPath });
      assert.equal((await loadUploadHistory(historyPath)).length, 0);

      await clearUploadHistory(historyPath);
      assert.equal((await loadUploadHistory(historyPath)).length, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("web/server API bridge & core service end-to-end", () => {
  it("handles config, worker discovery, streaming upload, history, and deletion without leaking raw tokens", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cfdrop-web-e2e-"));
    const kvStore = new Map<string, string>();
    const r2Store = new Map<string, Uint8Array>();

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.endsWith("/workers/scripts") && method === "GET") {
        return new Response(
          JSON.stringify({ success: true, result: [{ id: "cfdrop" }, { id: "my-cdn" }] }),
        );
      }
      if (url.endsWith("/workers/subdomain") && method === "GET") {
        return new Response(JSON.stringify({ success: true, result: { subdomain: "demo-user" } }));
      }
      if (url.includes("/workers/scripts/cfdrop") && method === "GET") {
        return new Response("export default {}", { status: 200 });
      }
      if (url.includes("/storage/kv/namespaces?per_page=100") && method === "GET") {
        return new Response(
          JSON.stringify({ success: true, result: [{ id: "kv-1", title: "cfdrop" }] }),
        );
      }
      if (url.endsWith("/r2/buckets") && method === "GET") {
        return new Response(
          JSON.stringify({ success: true, result: { buckets: [{ name: "cfdrop" }] } }),
        );
      }
      if (url.includes("/r2/buckets/cfdrop/objects/") && method === "PUT") {
        const key = decodeURIComponent(url.split("/objects/")[1]!);
        r2Store.set(key, new Uint8Array(init?.body as Uint8Array));
        return new Response(JSON.stringify({ success: true, result: {} }));
      }
      if (url.includes("/r2/buckets/cfdrop/objects/") && method === "DELETE") {
        const key = decodeURIComponent(url.split("/objects/")[1]!);
        r2Store.delete(key);
        return new Response(JSON.stringify({ success: true, result: {} }));
      }
      if (url.includes("/storage/kv/namespaces/kv-1/values/") && method === "PUT") {
        const key = decodeURIComponent(url.split("/values/")[1]!.split("?")[0]!);
        kvStore.set(key, String(init?.body ?? ""));
        return new Response(JSON.stringify({ success: true, result: {} }));
      }
      if (url.includes("/storage/kv/namespaces/kv-1/values/") && method === "GET") {
        const key = decodeURIComponent(url.split("/values/")[1]!);
        if (!kvStore.has(key)) return new Response("Not Found", { status: 404 });
        return new Response(kvStore.get(key)!, { status: 200 });
      }
      if (url.includes("/storage/kv/namespaces/kv-1/values/") && method === "DELETE") {
        const key = decodeURIComponent(url.split("/values/")[1]!);
        kvStore.delete(key);
        return new Response(JSON.stringify({ success: true, result: {} }));
      }
      if (url.includes("/storage/kv/namespaces/kv-1/keys") && method === "GET") {
        const keys = [...kvStore.keys()]
          .filter((k) => k.startsWith("meta:"))
          .map((name) => ({ name }));
        return new Response(JSON.stringify({ success: true, result: keys }));
      }

      return new Response(JSON.stringify({ success: false, errors: [{ code: 404, message: url }] }), {
        status: 404,
      });
    };

    const service = new CfDropCoreService({
      cwd: dir,
      env: {},
      globalConfigPath: join(dir, "config.json"),
      oauthTokenPath: join(dir, "oauth.json"),
      historyPath: join(dir, "history.json"),
      fetchImpl: mockFetch,
    });

    const server = createWebApiServer({ service, staticDir: join(dir, "nonexistent") });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 0. Reject cross-origin / cross-site CSRF requests to local API
      const csrfOriginRes = await fetch(`${baseUrl}/api/config`, {
        headers: { Origin: "https://evil.example" },
      });
      assert.equal(csrfOriginRes.status, 403);

      const csrfFetchSiteRes = await fetch(`${baseUrl}/api/config`, {
        headers: { "Sec-Fetch-Site": "cross-site" },
      });
      assert.equal(csrfFetchSiteRes.status, 403);

      // 1. Save credentials & language via PATCH /api/config
      const patchRes = await fetch(`${baseUrl}/api/config`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: "0123456789abcdef0123456789abcdef",
          apiToken: "super-secret-cf-token-9999",
          language: "ja",
        }),
      });
      assert.equal(patchRes.status, 200);
      const safeCfg = (await patchRes.json()) as SafeConfigSnapshot & { apiToken?: string };
      assert.equal(safeCfg.accountId, "0123456789abcdef0123456789abcdef");
      assert.equal(safeCfg.language, "ja");
      assert.equal(safeCfg.hasCredentials, true);
      assert.equal(safeCfg.apiToken, undefined, "Raw API token must never be returned");
      assert.match(safeCfg.maskedToken ?? "", /supe.*9999/);

      // 2. Discover Workers via GET /api/workers
      const workersRes = await fetch(`${baseUrl}/api/workers`);
      const workersData = (await workersRes.json()) as {
        workers: Array<{ name: string }>;
        subdomain: string;
      };
      assert.equal(workersData.subdomain, "demo-user");
      assert.ok(workersData.workers.some((w) => w.name === "my-cdn"));

      // 3. Stream upload via POST /api/upload
      const meta = {
        fileName: "hello.txt",
        workerName: "cfdrop",
        slug: "team/hello.txt",
        cache: "1d",
        expires: "24h",
        password: "demo-password",
        track: true,
      };
      const uploadRes = await fetch(`${baseUrl}/api/upload`, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-cfdrop-Meta": encodeURIComponent(JSON.stringify(meta)),
        },
        body: new TextEncoder().encode("Hello Web App!"),
      });
      assert.equal(uploadRes.status, 200);
      const lines = (await uploadRes.text()).trim().split("\n").map((l) => JSON.parse(l));
      const progressFrames = lines.filter((f) => f.type === "progress");
      const resultFrame = lines.find((f) => f.type === "result") as { data: AppUploadResponse };
      assert.ok(progressFrames.length >= 2);
      assert.equal(
        resultFrame.data.publicUrl,
        "https://cfdrop.demo-user.workers.dev/team/hello.txt",
      );
      assert.equal(resultFrame.data.effectiveCacheControl, "private, no-store");
      assert.equal(r2Store.size, 1);

      // 4. Verify history recorded
      const histRes = await fetch(`${baseUrl}/api/history`);
      const history = (await histRes.json()) as Array<{ slug: string; passwordProtected: boolean }>;
      assert.equal(history.length, 1);
      assert.equal(history[0]!.slug, "team/hello.txt");
      assert.equal(history[0]!.passwordProtected, true);

      // 5. Delete via DELETE /api/files
      const delRes = await fetch(`${baseUrl}/api/files?slug=${encodeURIComponent("team/hello.txt")}`, {
        method: "DELETE",
      });
      const delData = (await delRes.json()) as { deleted: boolean };
      assert.equal(delData.deleted, true);
      assert.equal(r2Store.size, 0);
    } finally {
      server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("settings saved from the UI", () => {
  it("take effect even when a project .cfdroprc.json defines the same key", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cfdrop-settings-"));
    try {
      const globalConfigPath = join(dir, "global", "config.json");
      const projectDir = join(dir, "project");
      const projectPath = join(projectDir, ".cfdroprc.json");
      await mkdir(projectDir, { recursive: true });
      await writeFile(projectPath, JSON.stringify({ language: "en", workerName: "team-worker" }));

      const service = new CfDropCoreService({ cwd: projectDir, env: {}, globalConfigPath });
      const snapshot = await service.updateSettings({ language: "ja" });
      assert.equal(snapshot.language, "ja");
      assert.equal((await service.getSafeConfig()).language, "ja");

      // Keys the update did not touch stay as the project defined them.
      const project = JSON.parse(await readFile(projectPath, "utf8")) as Record<string, unknown>;
      assert.deepEqual(project, { language: "ja", workerName: "team-worker" });
      const global = JSON.parse(await readFile(globalConfigPath, "utf8")) as Record<
        string,
        unknown
      >;
      assert.equal(global.language, "ja");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("local web server hardening", () => {
  it("rejects foreign Host headers, unknown API routes, and malformed JSON", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cfdrop-server-"));
    const service = new CfDropCoreService({
      cwd: dir,
      env: {},
      globalConfigPath: join(dir, "config.json"),
      historyPath: join(dir, "history.json"),
    });
    const server = createWebApiServer({ service, staticDir: join(dir, "nonexistent") });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const { request } = await import("node:http");
    const send = (path: string, init: { method?: string; host?: string; body?: string } = {}) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = request(
          {
            host: "127.0.0.1",
            port,
            path,
            method: init.method ?? "GET",
            headers: { Host: init.host ?? `127.0.0.1:${port}`, "Content-Type": "application/json" },
          },
          (res) => {
            let body = "";
            res.on("data", (c) => (body += c));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
          },
        );
        req.on("error", reject);
        req.end(init.body);
      });
    try {
      // DNS rebinding: a foreign name that resolves to 127.0.0.1.
      const rebound = await send("/api/config", { host: `evil.example:${port}` });
      assert.equal(rebound.status, 421);
      assert.equal((await send("/api/config", { host: `localhost:${port}` })).status, 200);

      const unknown = await send("/api/nope");
      assert.equal(unknown.status, 404);
      assert.match(unknown.body, /"error"/);

      const bad = await send("/api/config", { method: "PATCH", body: "{bad" });
      assert.equal(bad.status, 400);
      assert.match(bad.body, /valid JSON/);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await rm(dir, { recursive: true, force: true });
    }
  });
});

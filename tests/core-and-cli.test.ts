import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { runCli } from "../src/cli/index.ts";
import {
  CloudflareClient,
  KV_MAX_BLOB_BYTES,
  deleteFile,
  generateGatewayWorker,
  listFiles,
  loadConfig,
  loadUploadHistory,
  uploadFile,
} from "../src/core/index.ts";
import type { FileMetadata } from "../src/shared/types.ts";

/**
 * In-memory mock of Cloudflare REST API v4 (Workers, KV, R2, Subdomain)
 * used to test the entire Core SDK + CLI pipeline without network calls.
 */
function createMockCloudflareFetch() {
  const state = {
    subdomain: "my-byoa",
    kvNamespaces: new Map<string, { id: string; title: string }>(),
    kvValues: new Map<string, Map<string, string>>(),
    r2Buckets: new Set<string>(),
    r2Objects: new Map<string, Map<string, { bytes: Uint8Array; contentType: string }>>(),
    workers: new Map<string, { code: string; metadata: any; subdomainEnabled: boolean }>(),
  };

  let kvCounter = 1;

  const mockFetch: typeof fetch = async (input, init) => {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(urlStr);
    const method = (init?.method ?? "GET").toUpperCase();
    const path = url.pathname;

    // 1. Workers subdomain lookup
    if (method === "GET" && /\/accounts\/[^/]+\/workers\/subdomain$/.test(path)) {
      return Response.json({ success: true, result: { subdomain: state.subdomain } });
    }

    // 2. Enable workers.dev subdomain for a script
    const subMatch = path.match(/\/accounts\/[^/]+\/workers\/scripts\/([^/]+)\/subdomain$/);
    if (method === "POST" && subMatch) {
      const name = decodeURIComponent(subMatch[1]!);
      const w = state.workers.get(name);
      if (w) w.subdomainEnabled = true;
      return Response.json({ success: true, result: { enabled: true } });
    }

    // 3. Worker script inspect / deploy
    const workerMatch = path.match(/\/accounts\/[^/]+\/workers\/scripts\/([^/]+)$/);
    if (workerMatch) {
      const name = decodeURIComponent(workerMatch[1]!);
      if (method === "GET") {
        if (!state.workers.has(name)) {
          return new Response("Not Found", { status: 404 });
        }
        return new Response(state.workers.get(name)!.code, { status: 200 });
      }
      if (method === "PUT") {
        const form = init?.body as FormData;
        const metaBlob = form.get("metadata") as Blob;
        const metadata = JSON.parse(await metaBlob.text());
        const scriptBlob = form.get(metadata.main_module) as Blob;
        const code = await scriptBlob.text();
        state.workers.set(name, { code, metadata, subdomainEnabled: false });
        return Response.json({ success: true, result: { id: name, etag: "mock-etag" } });
      }
    }

    // 4. KV namespaces list / create
    if (/\/accounts\/[^/]+\/storage\/kv\/namespaces$/.test(path)) {
      if (method === "GET") {
        return Response.json({ success: true, result: [...state.kvNamespaces.values()] });
      }
      if (method === "POST") {
        const body = JSON.parse(String(init?.body)) as { title: string };
        const id = `kv-ns-${kvCounter++}`;
        const ns = { id, title: body.title };
        state.kvNamespaces.set(id, ns);
        state.kvValues.set(id, new Map());
        return Response.json({ success: true, result: ns });
      }
    }

    // 5. KV keys list
    const kvKeysMatch = path.match(/\/accounts\/[^/]+\/storage\/kv\/namespaces\/([^/]+)\/keys$/);
    if (method === "GET" && kvKeysMatch) {
      const nsId = decodeURIComponent(kvKeysMatch[1]!);
      const prefix = url.searchParams.get("prefix") ?? "";
      const map = state.kvValues.get(nsId) ?? new Map<string, string>();
      const keys = [...map.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((name) => ({ name }));
      return Response.json({ success: true, result: keys });
    }

    // 6. KV value get / put / delete
    const kvValMatch = path.match(/\/accounts\/[^/]+\/storage\/kv\/namespaces\/([^/]+)\/values\/(.+)$/);
    if (kvValMatch) {
      const nsId = decodeURIComponent(kvValMatch[1]!);
      const key = decodeURIComponent(kvValMatch[2]!);
      if (!state.kvValues.has(nsId)) {
        state.kvValues.set(nsId, new Map());
      }
      const map = state.kvValues.get(nsId)!;
      if (method === "PUT") {
        const raw = init?.body;
        const text =
          raw instanceof Uint8Array
            ? new TextDecoder().decode(raw)
            : String(raw ?? "");
        map.set(key, text);
        return Response.json({ success: true, result: null });
      }
      if (method === "GET") {
        if (!map.has(key)) return new Response("Not Found", { status: 404 });
        return new Response(map.get(key)!, { status: 200 });
      }
      if (method === "DELETE") {
        map.delete(key);
        return Response.json({ success: true, result: null });
      }
    }

    // 7. R2 buckets list / create
    if (/\/accounts\/[^/]+\/r2\/buckets$/.test(path)) {
      if (method === "GET") {
        return Response.json({
          success: true,
          result: { buckets: [...state.r2Buckets].map((name) => ({ name })) },
        });
      }
      if (method === "POST") {
        const body = JSON.parse(String(init?.body)) as { name: string };
        state.r2Buckets.add(body.name);
        state.r2Objects.set(body.name, new Map());
        return Response.json({ success: true, result: { name: body.name } });
      }
    }

    // 8. R2 object put / delete
    const r2ObjMatch = path.match(/\/accounts\/[^/]+\/r2\/buckets\/([^/]+)\/objects\/(.+)$/);
    if (r2ObjMatch) {
      const bucket = decodeURIComponent(r2ObjMatch[1]!);
      const key = r2ObjMatch[2]!
        .split("/")
        .map((seg) => decodeURIComponent(seg))
        .join("/");
      if (!state.r2Objects.has(bucket)) {
        state.r2Objects.set(bucket, new Map());
      }
      const map = state.r2Objects.get(bucket)!;
      if (method === "PUT") {
        const rawBody = init?.body as Uint8Array;
        const headers = new Headers(init?.headers);
        map.set(key, {
          bytes: new Uint8Array(rawBody),
          contentType: headers.get("Content-Type") ?? "application/octet-stream",
        });
        return Response.json({ success: true, result: { key } });
      }
      if (method === "DELETE") {
        map.delete(key);
        return Response.json({ success: true, result: null });
      }
    }

    return new Response(`Unhandled mock endpoint: ${method} ${path}`, { status: 500 });
  };

  return { state, mockFetch };
}

describe("core/worker-generator", () => {
  it("generates a valid ES module JS bundle with expected bindings", async () => {
    const bundle = await generateGatewayWorker({
      kvNamespaceId: "kv-123",
      r2BucketName: "my-bucket",
      authSecret: "secret-abc",
      siteTitle: "MyDrop",
    });

    assert.equal(bundle.metadata.main_module, "worker.js");
    assert.ok(bundle.jsModule.includes("export default"));
    assert.ok(!/^\s*import\b/m.test(bundle.jsModule), "generated bundle must not have runtime imports");

    // Verify generated JS is syntactically & functionally valid as a standalone ES Module
    const tmp = await mkdtemp(join(tmpdir(), "cfdrop-mod-"));
    try {
      const modPath = join(tmp, "worker.mjs");
      await writeFile(modPath, bundle.jsModule, "utf8");
      const mod = (await import(modPath)) as {
        default: { fetch: (req: Request, env: unknown, ctx: unknown) => Promise<Response> };
      };
      const healthRes = await mod.default.fetch(
        new Request("https://example.workers.dev/_health"),
        {},
        { waitUntil() {} },
      );
      assert.equal(healthRes.status, 200);
      const body = (await healthRes.json()) as { ok: boolean; service: string };
      assert.equal(body.ok, true);
      assert.equal(body.service, "cfdrop");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
    assert.ok(
      bundle.metadata.bindings.some(
        (b) => b.type === "kv_namespace" && b.name === "META_KV" && b.namespace_id === "kv-123",
      ),
    );
    assert.ok(
      bundle.metadata.bindings.some(
        (b) => b.type === "r2_bucket" && b.name === "FILES_BUCKET" && b.bucket_name === "my-bucket",
      ),
    );
    assert.ok(
      bundle.metadata.bindings.some(
        (b) => b.type === "secret_text" && b.name === "AUTH_SECRET" && b.text === "secret-abc",
      ),
    );

    // Update mode should preserve existing secret_text bindings
    const updateBundle = await generateGatewayWorker({
      kvNamespaceId: "kv-123",
      r2BucketName: "my-bucket",
      preserveExistingSecrets: true,
    });
    assert.deepEqual(updateBundle.metadata.keep_bindings, ["secret_text"]);
    assert.ok(!updateBundle.metadata.bindings.some((b) => b.type === "secret_text"));
  });
});

describe("core/config", () => {
  it("merges global, project, env, and override layers in strict precedence order", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "cfdrop-cfg-"));
    try {
      const globalPath = join(tmp, "global-config.json");
      const projectDir = join(tmp, "project");
      const nestedDir = join(projectDir, "sub");
      await writeFile(
        globalPath,
        JSON.stringify({
          accountId: "acc-global",
          apiToken: "tok-global",
          workerName: "worker-global",
          defaultCache: "1d",
        }),
      );

      await import("node:fs/promises").then((fs) => fs.mkdir(nestedDir, { recursive: true }));
      await writeFile(
        join(projectDir, ".cfdroprc.json"),
        JSON.stringify({
          workerName: "worker-project",
          r2BucketName: "bucket-project",
        }),
      );

      const resolved = await loadConfig({
        cwd: nestedDir,
        globalConfigPath: globalPath,
        env: {
          CF_API_TOKEN: "tok-env",
        },
        overrides: {
          workerName: "worker-cli",
        },
      });

      assert.equal(resolved.accountId, "acc-global");
      assert.equal(resolved.apiToken, "tok-env");
      assert.equal(resolved.workerName, "worker-cli");
      assert.equal(resolved.r2BucketName, "bucket-project");
      assert.equal(resolved.defaultCache, "1d");
      assert.equal(resolved.loadedSources.length, 2);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("core + cli end-to-end upload, list, delete flow", () => {
  it("provisions resources, deploys worker, uploads password-protected tracked file, copies URL, lists and deletes", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "cfdrop-e2e-"));
    const sampleFile = join(tmp, "report.pdf");
    await writeFile(sampleFile, Buffer.from("%PDF-1.7 dummy content"));

    try {
      const { state, mockFetch } = createMockCloudflareFetch();
      const client = new CloudflareClient({
        accountId: "acc-123",
        apiToken: "tok-123",
        fetchImpl: mockFetch,
      });

      const stdoutLines: string[] = [];
      let copiedUrl = "";

      const exitCode = await runCli(
        [
          "upload",
          sampleFile,
          "--worker",
          "my-drop",
          "--slug",
          "q4/report",
          "--cache",
          "7d",
          "--expires",
          "24h",
          "--password",
          "my-pass",
          "--track",
          "--json",
        ],
        {
          client,
          cwd: tmp,
          globalConfigPath: join(tmp, "nonexistent-global.json"),
          env: {
            CF_ACCOUNT_ID: "acc-123",
            CF_API_TOKEN: "tok-123",
          },
          stdout: (line) => stdoutLines.push(line),
          stderr: () => {},
          copyClipboard: async (text) => {
            copiedUrl = text;
            return true;
          },
        },
      );

      assert.equal(exitCode, 0);
      const output = JSON.parse(stdoutLines.join("\n"));
      assert.equal(output.publicUrl, "https://my-drop.my-byoa.workers.dev/q4/report");
      assert.equal(copiedUrl, output.publicUrl);
      assert.equal(output.gatewayDeployed, true);
      assert.equal(output.effectiveCacheControl, "private, no-store");
      assert.equal(output.metadata.contentType, "application/pdf");
      assert.equal(output.metadata.trackingEnabled, true);
      assert.ok(output.metadata.passwordHash.startsWith("pbkdf2_sha256$"));
      assert.ok(!output.metadata.passwordHash.includes("my-pass"));

      // Verify Worker was deployed with KV, R2, and AUTH_SECRET bindings
      const deployedWorker = state.workers.get("my-drop");
      assert.ok(deployedWorker);
      assert.equal(deployedWorker.subdomainEnabled, true);

      // Verify R2 object and KV metadata exist under simplified `cfdrop` default bucket & KV
      const r2Obj = state.r2Objects.get("cfdrop")?.get("files/q4/report/report.pdf");
      assert.ok(r2Obj);
      assert.equal(r2Obj.contentType, "application/pdf");

      const kvNsId = [...state.kvNamespaces.keys()][0]!;
      assert.equal(state.kvNamespaces.get(kvNsId)?.title, "cfdrop");
      const rawMeta = state.kvValues.get(kvNsId)?.get("meta:q4/report");
      assert.ok(rawMeta);
      const parsedMeta = JSON.parse(rawMeta) as FileMetadata;
      assert.equal(parsedMeta.slug, "q4/report");

      // Verify CLI upload recorded entry in shared local upload history
      const historyAfterUpload = await loadUploadHistory(join(tmp, "history.json"));
      assert.equal(historyAfterUpload.length, 1);
      assert.equal(historyAfterUpload[0]?.slug, "q4/report");

      // Seed a tracker event key to ensure deleteFile cleans up `track:event:<slug>:*`
      state.kvValues.get(kvNsId)?.set("track:event:q4/report:12345", "{}");
      state.kvValues.get(kvNsId)?.set("track:summary:q4/report", "{}");

      // Verify Core listFiles & CLI delete (cleans up R2, KV meta/tracker keys, and local history)
      const config = await loadConfig({
        cwd: tmp,
        globalConfigPath: join(tmp, "nonexistent-global.json"),
        env: { CF_ACCOUNT_ID: "acc-123", CF_API_TOKEN: "tok-123" },
        overrides: { workerName: "my-drop" },
      });

      const listed = await listFiles(config, client);
      assert.equal(listed.length, 1);
      assert.equal(listed[0]?.slug, "q4/report");

      const delExit = await runCli(["delete", "q4/report", "--worker", "my-drop", "--json"], {
        client,
        cwd: tmp,
        globalConfigPath: join(tmp, "nonexistent-global.json"),
        env: { CF_ACCOUNT_ID: "acc-123", CF_API_TOKEN: "tok-123" },
        stdout: () => {},
        stderr: () => {},
      });
      assert.equal(delExit, 0);
      assert.equal((await listFiles(config, client)).length, 0);
      assert.equal(state.r2Objects.get("cfdrop")?.has("files/q4/report/report.pdf"), false);
      assert.equal(state.kvValues.get(kvNsId)?.has("track:event:q4/report:12345"), false);
      assert.equal(state.kvValues.get(kvNsId)?.has("track:summary:q4/report"), false);
      assert.equal((await loadUploadHistory(join(tmp, "history.json"))).length, 0);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("automatically falls back to Workers KV when R2 is not enabled (error 10042)", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "cfdrop-kv-fallback-"));
    try {
      const { state, mockFetch } = createMockCloudflareFetch();
      const r2DisabledFetch: typeof fetch = async (input, init) => {
        const urlStr = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (urlStr.includes("/r2/buckets")) {
          return Response.json(
            {
              success: false,
              errors: [{ code: 10042, message: "Please enable R2 through the Cloudflare Dashboard." }],
            },
            { status: 403 },
          );
        }
        return mockFetch(input, init);
      };

      const client = new CloudflareClient({
        accountId: "acc-no-r2",
        apiToken: "tok-no-r2",
        fetchImpl: r2DisabledFetch,
      });

      // Connection check should still pass overall with r2.notEnabled = true
      const diag = await client.verifyConnection();
      assert.equal(diag.ok, true);
      assert.equal(diag.r2.ok, false);
      assert.equal(diag.r2.notEnabled, true);
      assert.match(diag.r2.dashboardUrl ?? "", /acc-no-r2\/r2\/overview/);

      const config = await loadConfig({
        cwd: tmp,
        globalConfigPath: join(tmp, "none.json"),
        oauthTokenPath: join(tmp, "none-oauth.json"),
        env: { CF_ACCOUNT_ID: "acc-no-r2", CF_API_TOKEN: "tok-no-r2" },
      });

      const uploaded = await uploadFile(
        config,
        {
          fileName: "hello.txt",
          content: new TextEncoder().encode("Zero-friction KV fallback!"),
          slug: "zero-friction",
        },
        client,
      );

      assert.equal(uploaded.storageBackend, "kv");
      assert.equal(uploaded.r2FallbackUsed, true);
      assert.equal(uploaded.metadata.storage, "kv");
      assert.equal(uploaded.metadata.kvBlobKey, "blob:zero-friction");

      // Worker should have been deployed cleanly under default `cfdrop` name WITHOUT an r2_bucket binding
      const worker = state.workers.get("cfdrop");
      assert.ok(worker);
      assert.equal(
        worker.metadata.bindings.some((b: { type: string }) => b.type === "r2_bucket"),
        false,
      );

      // Binary payload should be present in KV and cleaned up on delete
      const kvNsId = [...state.kvNamespaces.keys()][0]!;
      assert.equal(
        state.kvValues.get(kvNsId)?.get("blob:zero-friction"),
        "Zero-friction KV fallback!",
      );

      const del = await deleteFile(config, "zero-friction", client);
      assert.equal(del.deleted, true);
      assert.equal(state.kvValues.get(kvNsId)?.has("blob:zero-friction"), false);

      // Oversized file (> 25 MB) on KV fallback should provide direct R2 dashboard URL
      const huge = new Uint8Array(KV_MAX_BLOB_BYTES + 1);
      await assert.rejects(
        () =>
          uploadFile(
            config,
            { fileName: "huge.bin", content: huge, slug: "huge" },
            client,
          ),
        /https:\/\/dash\.cloudflare\.com\/acc-no-r2\/r2\/overview/,
      );
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("paginates Cloudflare KV key listings via result_info.cursor", async () => {
    const seenCursors: string[] = [];
    const paginatedFetch: typeof fetch = async (input) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      const cursor = url.searchParams.get("cursor") ?? "";
      seenCursors.push(cursor);
      if (!cursor) {
        return Response.json({
          success: true,
          result: [{ name: "meta:one" }, { name: "meta:two" }],
          result_info: { cursor: "page-2" },
        });
      }
      return Response.json({
        success: true,
        result: [{ name: "meta:three" }],
        result_info: { cursor: "" },
      });
    };

    const client = new CloudflareClient({
      accountId: "acc-page",
      apiToken: "tok-page",
      fetchImpl: paginatedFetch,
    });

    const keys = await client.listKvKeys("kv-ns-1", "meta:");
    assert.deepEqual(keys.map((k) => k.name), ["meta:one", "meta:two", "meta:three"]);
    assert.deepEqual(seenCursors, ["", "page-2"]);
  });
});

describe("cli error messages", () => {
  it("names a missing file instead of showing the raw system error", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cfdrop-missing-"));
    try {
      const errors: string[] = [];
      const exitCode = await runCli(["no-such-file.txt"], {
        cwd: dir,
        env: { CFDROP_ACCOUNT_ID: "a".repeat(32), CFDROP_API_TOKEN: "test-token" },
        globalConfigPath: join(dir, "config.json"),
        oauthTokenPath: join(dir, "oauth-tokens.json"),
        stdout: () => {},
        stderr: (message) => errors.push(message),
        isTTY: false,
      });
      assert.equal(exitCode, 1);
      assert.match(errors[0] ?? "", /File not found: .*no-such-file\.txt/);
      assert.doesNotMatch(errors.join("\n"), /ENOENT/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { CfDropCoreService } from "../../core/service.ts";
import { APP_CATALOGS } from "../../shared/app-i18n/index.ts";
import type { UploadHistoryEntry } from "../../shared/types.ts";
import type { UploadFormState } from "../../shared/upload-form.ts";
import { NativeHost } from "../host/host.ts";
import type {
  HistoryPage,
  HostInfo,
  StagedFileView,
  UploadBatchResult,
  UploadFormDescription,
} from "../host/protocol.ts";

let dir: string;
let events: Array<{ event: string; data: unknown }>;

const entry = (patch: Partial<UploadHistoryEntry>): UploadHistoryEntry => ({
  id: "1",
  slug: "abc",
  publicUrl: "https://cfdrop.example.workers.dev/abc",
  workerName: "cfdrop",
  fileName: "photo.png",
  contentType: "image/png",
  size: 2048,
  storageBackend: "r2",
  cacheControl: "no-store",
  effectiveCacheControl: "no-store",
  passwordProtected: false,
  trackingEnabled: false,
  uploadedAt: "2026-01-02T03:04:05.000Z",
  ...patch,
});

function createHost(): NativeHost {
  events = [];
  return new NativeHost({
    service: new CfDropCoreService({
      cwd: dir,
      env: {},
      globalConfigPath: join(dir, "config.json"),
      oauthTokenPath: join(dir, "tokens.json"),
      historyPath: join(dir, "history.json"),
      fetchImpl: () => Promise.reject(new Error("The network is off in tests.")),
    }),
    emit: (event, data) => void events.push({ event, data }),
    stateDir: dir,
    homeDir: dir,
    shareBatchDelayMs: 5,
  });
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "cfdrop-host-"));
  await writeFile(join(dir, "photo.png"), "png");
  await writeFile(
    join(dir, "history.json"),
    JSON.stringify([
      entry({}),
      entry({
        id: "2",
        slug: "docs/report",
        fileName: "report.pdf",
        contentType: "application/pdf",
        size: 1024,
        passwordProtected: true,
        expiresAt: "2026-01-03T00:00:00.000Z",
      }),
    ]),
  );
});
after(() => rm(dir, { recursive: true, force: true }));

describe("NativeHost", () => {
  it("describes the app at startup in the configured language", async () => {
    const host = createHost();
    const info = (await host.call("initialize", {})) as HostInfo;
    assert.equal(info.config.hasCredentials, false);
    assert.equal(info.messages["nav.upload"], APP_CATALOGS.en["nav.upload"]);
    assert.equal(info.locales.length, 7);
  });

  it("rejects unknown and inherited method names", async () => {
    const host = createHost();
    await assert.rejects(host.call("toString", {}), /Unknown method/);
    await assert.rejects(host.call(7, {}), /Unknown method/);
  });

  it("stages files with everything a row shows", async () => {
    const host = createHost();
    const files = (await host.call("stageFiles", {
      paths: [join(dir, "photo.png"), join(dir, "missing.txt"), dir],
    })) as StagedFileView[];
    assert.equal(files.length, 1);
    assert.equal(files[0]?.category, "image");
    assert.equal(files[0]?.sizeLabel, "3 B");
    assert.equal(files[0]?.typeLabel, "image/png");
  });

  it("filters history while the totals keep counting everything", async () => {
    const host = createHost();
    const page = (await host.call("queryHistory", {
      source: "recent",
      query: "REPORT",
      filter: "protected",
    })) as HistoryPage;
    assert.deepEqual(page.items.map((item) => item.slug), ["docs/report"]);
    assert.equal(page.items[0]?.expired, true);
    assert.match(page.items[0]?.expiresLabel ?? "", /Expires/);
    assert.equal(page.total, 2);
    assert.deepEqual(page.metrics, { files: 2, volumeLabel: "3.0 KB", protected: 1, tracked: 0 });
  });

  it("shows no hosted files when signed out, without touching the network", async () => {
    const host = createHost();
    const page = (await host.call("queryHistory", { source: "remote" })) as HistoryPage;
    assert.deepEqual(page.items, []);
    assert.equal(page.recentCount, 2);
  });

  it("previews the public URL and flags invalid values", async () => {
    const host = createHost();
    const form = (await host.call("newUploadForm", {})) as UploadFormState;
    const describeForm = (patch: Partial<UploadFormState>, discovery: object) =>
      host.call("describeUpload", {
        form: { ...form, ...patch },
        discovery: { workers: ["cfdrop"], ...discovery },
      }) as Promise<UploadFormDescription>;

    const auto = await describeForm({}, { subdomain: "example" });
    assert.equal(auto.previewBase, "https://cfdrop.example.workers.dev/");
    assert.equal(auto.previewSlug, form.autoSlugPreview);
    assert.equal(auto.showCustomWorkerInput, false);

    const custom = await describeForm(
      { slugMode: "custom", customSlug: "/a b", workerName: "Bad_Name" },
      { customDomain: "https://files.example.com/" },
    );
    assert.equal(custom.endpointHost, "files.example.com");
    assert.equal(custom.previewBase, "https://files.example.com/");
    assert.equal(custom.slugInvalid, true);
    assert.equal(custom.workerInvalid, true);
    assert.equal(custom.showCustomWorkerInput, true);
  });

  it("explains in the app's language why a form cannot be uploaded", async () => {
    const host = createHost();
    const form = (await host.call("newUploadForm", {})) as UploadFormState;
    const files = [{ path: join(dir, "photo.png"), fileName: "photo.png" }];
    const upload = (patch: Partial<UploadFormState>, list = files) =>
      host.call("upload", { taskId: "t", files: list, form: { ...form, ...patch } }) as Promise<UploadBatchResult>;

    assert.equal((await upload({}, [])).error, APP_CATALOGS.en["upload.noFileSelected"]);
    assert.equal(
      (await upload({ passwordEnabled: true })).error,
      APP_CATALOGS.en["field.password.required"],
    );
    assert.equal(
      (await upload({ expirationPreset: "custom", customExpiresLocal: "2020-01-01T00:00:00Z" })).error,
      APP_CATALOGS.en["field.expires.invalidFuture"],
    );
  });

  it("reports a quick share that fails because nobody is signed in", async () => {
    const host = createHost();
    await host.call("share", { paths: [join(dir, "photo.png")] });
    const deadline = Date.now() + 2000;
    const isIdle = () =>
      events.some(({ event, data }) => event === "shareJobs" && !(data as { busy: boolean }).busy);
    while (!isIdle() && Date.now() < deadline) await new Promise((done) => setTimeout(done, 5));

    // Never "not busy" while a file still waits: the app may quit when it is not busy.
    for (const { event, data } of events) {
      if (event !== "shareJobs") continue;
      const { busy, jobs } = data as { busy: boolean; jobs: Array<{ status: string }> };
      if (!busy) assert.ok(jobs.every((job) => job.status !== "queued"));
    }

    const last = events.filter(({ event }) => event === "shareJobs").at(-1)?.data as {
      jobs: Array<{ status: string; errorCode: string; sizeLabel: string }>;
    };
    assert.deepEqual(
      last.jobs.map((job) => [job.status, job.errorCode, job.sizeLabel]),
      [["failed", "notSignedIn", "3 B"]],
    );
    const finished = events.find(({ event }) => event === "shareFinished")?.data as object;
    assert.deepEqual(finished, {
      clipboardText: "",
      title: APP_CATALOGS.en["share.notifyFailedTitle"],
      body: APP_CATALOGS.en["share.notifyFailedBody"].replace("{count}", "1"),
      failed: true,
    });
  });
});

describe("cfdrop-host process", () => {
  it("answers line by line, survives bad input, and exits when stdin closes", async () => {
    const entryPath = fileURLToPath(new URL("../host/index.ts", import.meta.url));
    const child = spawn(process.execPath, [entryPath], {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir, XDG_CONFIG_HOME: dir },
      stdio: ["pipe", "pipe", "ignore"],
    });
    const exited = new Promise<number | null>((done) => child.on("exit", done));
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const next = async () => JSON.parse((await lines.next()).value as string) as Record<string, unknown>;

    child.stdin.write("not json\n");
    child.stdin.write(`${JSON.stringify({ id: 1, method: "nope" })}\n`);
    assert.deepEqual(await next(), { id: 1, ok: false, error: "Unknown method: nope" });
    child.stdin.write(`${JSON.stringify({ id: 2, method: "randomSlug" })}\n`);
    const reply = await next();
    assert.equal(reply.ok, true);
    assert.match(String(reply.data), /^[a-z2-9]{8}$/);

    child.stdin.end();
    assert.equal(await exited, 0);
  });
});

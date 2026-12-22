import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StagedUploadFile } from "../../shared/adapter.ts";
import type { ShareJob } from "../host/quick-share.ts";
import { QuickShareController } from "../host/quick-share.ts";
import type { QuickShareHost } from "../host/quick-share.ts";

function stage(paths: readonly string[]): StagedUploadFile[] {
  return paths.map((path) => ({
    id: path,
    fileName: path,
    size: 1,
    contentType: "text/plain",
    localPath: `/tmp/${path}`,
  }));
}

function createHost(overrides: Partial<QuickShareHost> = {}) {
  const calls = {
    windows: 0,
    clipboard: [] as string[],
    notifications: [] as Array<{ succeeded: ShareJob[]; failed: ShareJob[] }>,
    uploads: [] as string[],
    idle: 0,
    last: [] as readonly ShareJob[],
  };
  let resolveIdle!: () => void;
  const idle = new Promise<void>((resolve) => (resolveIdle = resolve));
  const host: QuickShareHost = {
    stageFiles: async (paths) => stage(paths),
    isSignedIn: async () => true,
    upload: async (file) => {
      calls.uploads.push(file.fileName);
      if (file.fileName.startsWith("bad")) throw new Error("boom");
      return { publicUrl: `https://example.workers.dev/${file.fileName}` };
    },
    showWindow: () => void calls.windows++,
    publish: (jobs) => void (calls.last = jobs),
    copyToClipboard: (text) => void calls.clipboard.push(text),
    notify: (result) => void calls.notifications.push(result),
    onIdle: () => {
      calls.idle++;
      resolveIdle();
    },
    ...overrides,
  };
  return { host, calls, idle };
}

describe("QuickShareController", () => {
  it("batches files from several launches, uploads them, and copies all links once", async () => {
    const { host, calls, idle } = createHost();
    const controller = new QuickShareController(host, { batchDelayMs: 5 });
    controller.enqueue(["a.txt"]);
    controller.enqueue(["b.txt"]);
    assert.equal(controller.isBusy(), true);
    await idle;

    assert.deepEqual(calls.uploads, ["a.txt", "b.txt"]);
    assert.deepEqual(calls.clipboard, [
      "https://example.workers.dev/a.txt\nhttps://example.workers.dev/b.txt",
    ]);
    assert.equal(calls.notifications.length, 1);
    assert.equal(calls.notifications[0]?.succeeded.length, 2);
    assert.deepEqual(
      calls.last.map((job) => job.status),
      ["done", "done"],
    );
    assert.equal(controller.isBusy(), false);
  });

  it("reports failures and still copies the successful links", async () => {
    const { host, calls, idle } = createHost();
    const controller = new QuickShareController(host, { batchDelayMs: 1 });
    controller.enqueue(["ok.txt", "bad.txt"]);
    await idle;

    assert.deepEqual(calls.clipboard, ["https://example.workers.dev/ok.txt"]);
    assert.equal(calls.notifications[0]?.failed[0]?.error, "boom");
  });

  it("fails every file with a sign-in hint when not signed in, without uploading", async () => {
    const { host, calls, idle } = createHost({ isSignedIn: async () => false });
    const controller = new QuickShareController(host, { batchDelayMs: 1 });
    controller.enqueue(["a.txt"]);
    await idle;

    assert.deepEqual(calls.uploads, []);
    assert.equal(calls.last[0]?.errorCode, "notSignedIn");
    assert.deepEqual(calls.clipboard, []);
  });

  it("stays busy until the notification is out, and picks up files that arrive meanwhile", async () => {
    let controller: QuickShareController;
    const order: string[] = [];
    const { host, calls, idle } = createHost({
      notify: async ({ succeeded }) => {
        if (order.length === 0) controller.enqueue(["late.txt"]);
        await new Promise((done) => setTimeout(done, 20));
        assert.equal(controller.isBusy(), true);
        order.push(...succeeded.map((job) => job.fileName));
      },
    });
    controller = new QuickShareController(host, { batchDelayMs: 1 });
    controller.enqueue(["first.txt"]);
    await idle;

    assert.deepEqual(order, ["first.txt", "late.txt"]);
    assert.equal(calls.idle, 1);
    assert.equal(controller.isBusy(), false);
  });
});

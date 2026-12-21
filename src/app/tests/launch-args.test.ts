import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseLaunchArgs, parseQuickActionMessage, quickActionAckName } from "../electron/launch-args.ts";

describe("parseLaunchArgs", () => {
  it("treats plain paths as files to open", () => {
    assert.deepEqual(parseLaunchArgs(["a.txt", "b.png"]), { share: [], open: ["a.txt", "b.png"] });
  });

  it("treats paths after --share as files to upload", () => {
    assert.deepEqual(parseLaunchArgs(["--share", "a.txt", "b.png"]), {
      share: ["a.txt", "b.png"],
      open: [],
    });
  });

  it("ignores Chromium and macOS flags", () => {
    assert.deepEqual(parseLaunchArgs(["--allow-file-access", "-psn_0_42"]), { share: [], open: [] });
  });
});

describe("parseQuickActionMessage", () => {
  const id = "6B5F7D52-2B8E-4C38-9D35-6F2B7C1A0001";
  const message = (body: object) => JSON.stringify({ id, ...body });

  it("turns a share message into files to upload", () => {
    assert.deepEqual(parseQuickActionMessage(message({ action: "share", paths: ["/a b.txt", "/c"] })), {
      id,
      request: { share: ["/a b.txt", "/c"], open: [] },
    });
  });

  it("turns an open message into files to stage", () => {
    assert.deepEqual(parseQuickActionMessage(message({ action: "open", paths: ["/a"] }))?.request, {
      share: [],
      open: ["/a"],
    });
  });

  it("rejects anything else", () => {
    for (const bad of [
      undefined,
      "not json",
      JSON.stringify({ id: "x", action: "share", paths: ["/a"] }),
      message({ action: "delete", paths: ["/a"] }),
      message({ action: "share", paths: [] }),
      message({ action: "share", paths: ["relative.txt"] }),
      message({ action: "share", paths: [42] }),
    ]) {
      assert.equal(parseQuickActionMessage(bad), null, String(bad));
    }
  });

  it("answers on a name that carries the request id", () => {
    assert.equal(quickActionAckName(id), `dev.cfdrop.app.quick-action.ack.${id}`);
  });
});

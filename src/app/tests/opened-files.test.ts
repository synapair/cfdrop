import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { OpenedFilesQueue, extractPathArgs, stageLocalFiles } from "../electron/opened-files.ts";

let dir = "";

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "cfdrop-app-test-"));
  await writeFile(join(dir, "report.pdf"), "pdf");
  await writeFile(join(dir, "photo.png"), "png");
  await mkdir(join(dir, "folder"));
});

after(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("extractPathArgs", () => {
  it("drops flags and empty arguments", () => {
    assert.deepEqual(extractPathArgs(["--inspect", "-psn_0_1234", " ", "a.txt", " b.txt "]), [
      "a.txt",
      "b.txt",
    ]);
  });
});

describe("stageLocalFiles", () => {
  it("stages regular files with name, size, and MIME type", async () => {
    const staged = await stageLocalFiles([join(dir, "report.pdf")], true);
    assert.equal(staged.length, 1);
    assert.equal(staged[0]?.fileName, "report.pdf");
    assert.equal(staged[0]?.size, 3);
    assert.equal(staged[0]?.contentType, "application/pdf");
    assert.equal(staged[0]?.localPath, join(dir, "report.pdf"));
    assert.equal(staged[0]?.openedFromOs, true);
  });

  it("skips directories, missing paths, and duplicates", async () => {
    const file = join(dir, "photo.png");
    const staged = await stageLocalFiles(
      [file, file, join(dir, "folder"), join(dir, "missing.txt")],
      false,
    );
    assert.deepEqual(
      staged.map((f) => f.fileName),
      ["photo.png"],
    );
  });

  it("accepts file:// URLs and paths relative to a working directory", async () => {
    const staged = await stageLocalFiles(
      [pathToFileURL(join(dir, "report.pdf")).href, "photo.png"],
      true,
      dir,
    );
    assert.deepEqual(
      staged.map((f) => f.fileName),
      ["report.pdf", "photo.png"],
    );
  });
});

describe("OpenedFilesQueue", () => {
  it("buffers files until the renderer consumes them, then delivers directly", async () => {
    const queue = new OpenedFilesQueue();
    await queue.add([join(dir, "report.pdf")]);

    const delivered: string[] = [];
    const pending = queue.consume((files) => delivered.push(...files.map((f) => f.fileName)));
    assert.deepEqual(
      pending.map((f) => f.fileName),
      ["report.pdf"],
    );

    await queue.add([join(dir, "photo.png")]);
    assert.deepEqual(delivered, ["photo.png"]);

    queue.detach();
    await queue.add([join(dir, "report.pdf")]);
    assert.deepEqual(delivered, ["photo.png"]);
    assert.equal(queue.consume(() => {}).length, 1);
  });
});

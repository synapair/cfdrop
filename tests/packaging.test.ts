import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  parseSha256Sums,
  updatePackageManifests,
} from "../scripts/update-package-manifests.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("packaging manifests & updater", () => {
  it("parses SHA256SUMS.txt and stamps version + hashes across all package manager manifests", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "cfdrop-manifests-"));
    try {
      await cp(join(ROOT, "packaging"), join(tmp, "packaging"), { recursive: true });
      await cp(join(ROOT, "flake.nix"), join(tmp, "flake.nix"));

      const sampleSums = [
        `${"a".repeat(64)}  cfdrop-cli-darwin-arm64.tar.gz`,
        `${"b".repeat(64)}  cfdrop-cli-darwin-x64.tar.gz`,
        `${"c".repeat(64)}  cfdrop-cli-linux-arm64.tar.gz`,
        `${"d".repeat(64)}  cfdrop-cli-linux-x64.tar.gz`,
        `${"e".repeat(64)}  cfdrop-cli-windows-x64.zip`,
        `${"f".repeat(64)}  cfdrop-app-darwin-arm64.app.zip`,
        `${"1".repeat(64)}  cfdrop-app-darwin-x64.app.zip`,
      ].join("\n");

      const checksums = parseSha256Sums(sampleSums);
      assert.equal(checksums["cfdrop-cli-darwin-arm64.tar.gz"], "a".repeat(64));
      assert.equal(checksums["cfdrop-cli-windows-x64.zip"], "e".repeat(64));

      updatePackageManifests({
        rootDir: tmp,
        version: "0.3.0",
        checksums,
      });

      const brewFormula = await readFile(join(tmp, "packaging/homebrew/cfdrop.rb"), "utf8");
      assert.match(brewFormula, /version "0\.3\.0"/);
      assert.ok(brewFormula.includes("a".repeat(64)));
      assert.ok(brewFormula.includes("d".repeat(64)));

      const brewCask = await readFile(join(tmp, "packaging/homebrew/Casks/cfdrop.rb"), "utf8");
      assert.match(brewCask, /version "0\.3\.0"/);
      assert.ok(brewCask.includes("f".repeat(64)));
      assert.ok(brewCask.includes("1".repeat(64)));

      const scoop = JSON.parse(await readFile(join(tmp, "packaging/scoop/cfdrop.json"), "utf8"));
      assert.equal(scoop.version, "0.3.0");
      assert.equal(scoop.architecture["64bit"].hash, "e".repeat(64));

      const wingetInstaller = await readFile(
        join(tmp, "packaging/winget/synapair.cfdrop.installer.yaml"),
        "utf8",
      );
      assert.match(wingetInstaller, /PackageVersion: 0\.3\.0/);
      assert.ok(wingetInstaller.includes("e".repeat(64)));

      const pkgbuild = await readFile(join(tmp, "packaging/aur/PKGBUILD"), "utf8");
      assert.match(pkgbuild, /^pkgver=0\.3\.0$/m);
      assert.ok(pkgbuild.includes("d".repeat(64)));
      assert.ok(pkgbuild.includes("c".repeat(64)));

      const nfpm = await readFile(join(tmp, "packaging/nfpm/nfpm.yaml"), "utf8");
      assert.match(nfpm, /version: "0\.3\.0"/);

      const flake = await readFile(join(tmp, "flake.nix"), "utf8");
      assert.match(flake, /version = "0\.3\.0";/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

#!/usr/bin/env node
/**
 * Packages the Linux app (GTK 4, Python) into src/native/release:
 *
 *   cfdrop-app-linux-<arch>.tar.gz   run ./cfdrop-app from the extracted folder
 *   cfdrop-app-linux-<arch>.deb/.rpm when nFPM is installed (https://nfpm.goreleaser.com)
 *
 *   --arch=x64|arm64|all   default: this computer's
 */

import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildHost } from "./build-host.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const LINUX = join(ROOT, "src", "native", "linux");
const RELEASE = join(ROOT, "src", "native", "release");
const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const hasNfpm = spawnSync("nfpm", ["--version"], { stdio: "ignore" }).status === 0;

function build(arch) {
  const work = mkdtempSync(join(tmpdir(), "cfdrop-linux-"));
  const stage = join(work, "cfdrop-app");
  mkdirSync(stage);
  cpSync(join(LINUX, "cfdrop_app"), join(stage, "cfdrop_app"), {
    recursive: true,
    filter: (source) => !source.includes("__pycache__"),
  });
  cpSync(join(LINUX, "packaging", "cfdrop-app"), join(stage, "cfdrop-app"));
  chmodSync(join(stage, "cfdrop-app"), 0o755);
  buildHost(`linux-${arch}`, join(stage, "cfdrop-host"));

  mkdirSync(RELEASE, { recursive: true });
  const name = join(RELEASE, `cfdrop-app-linux-${arch}`);
  execFileSync("tar", ["-czf", `${name}.tar.gz`, "-C", work, "cfdrop-app"]);
  console.log(`Packaged ${name}.tar.gz`);

  if (hasNfpm) {
    const values = { ARCH: arch === "x64" ? "amd64" : "arm64", VERSION: version, STAGE: stage };
    const config = join(work, "nfpm.yaml");
    const template = readFileSync(join(LINUX, "packaging", "nfpm.yaml"), "utf8");
    writeFileSync(config, template.replace(/\$\{(\w+)\}/g, (_, key) => values[key]));
    for (const format of ["deb", "rpm"]) {
      const target = join(work, `package.${format}`);
      execFileSync("nfpm", ["package", "-f", config, "-p", format, "-t", target], { cwd: ROOT, stdio: "inherit" });
      cpSync(target, `${name}.${format}`);
      console.log(`Packaged ${name}.${format}`);
    }
  } else {
    console.log("nFPM not found: skipped the .deb and .rpm packages.");
  }
  rmSync(work, { recursive: true, force: true });
}

const requested = process.argv.find((arg) => arg.startsWith("--arch="))?.slice("--arch=".length) ?? process.arch;
for (const arch of requested === "all" ? ["x64", "arm64"] : [requested]) build(arch);

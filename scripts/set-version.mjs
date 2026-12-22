#!/usr/bin/env node
/**
 * Sets the version everywhere it is written down. Run it before tagging a release: the release
 * workflow stops when the tag and package.json differ.
 *
 *   npm run bump -- 1.2.3
 *
 * Package manifests keep the checksums of the previous release until the release workflow stamps
 * the new ones.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { updatePackageManifests } from "./update-package-manifests.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKSPACES = ["src/ui", "src/app", "src/web"];
const version = (process.argv[2] ?? "").replace(/^v/, "");

if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error("Usage: npm run bump -- <version>   (for example 1.2.3)");
  process.exit(1);
}

function edit(file, change) {
  const path = join(ROOT, file);
  writeFileSync(path, change(readFileSync(path, "utf8")));
}

function editJson(file, change) {
  edit(file, (text) => {
    const data = JSON.parse(text);
    change(data);
    return `${JSON.stringify(data, null, 2)}\n`;
  });
}

function setPackageVersion(pkg) {
  pkg.version = version;
  // An older version here would make npm look for the workspace package in the registry.
  for (const list of [pkg.dependencies, pkg.devDependencies]) {
    if (list?.["@cfdrop/ui"]) list["@cfdrop/ui"] = version;
  }
}

for (const dir of ["", ...WORKSPACES]) editJson(join(dir, "package.json"), setPackageVersion);
editJson("package-lock.json", (lock) => {
  lock.version = version;
  for (const dir of ["", ...WORKSPACES]) setPackageVersion(lock.packages[dir]);
});
edit("src/shared/constants.ts", (text) =>
  text.replace(/APP_VERSION = "[^"]+"/, `APP_VERSION = "${version}"`),
);
edit("CHANGELOG.md", (text) => {
  if (text.includes(`## [${version}]`)) return text;
  const date = new Date().toISOString().slice(0, 10);
  return text.replace("## [Unreleased]\n", `## [Unreleased]\n\n## [${version}] - ${date}\n`);
});
updatePackageManifests({ rootDir: ROOT, version });
execFileSync(process.execPath, [join(ROOT, "scripts", "build-worker.mjs")], { stdio: "inherit" });
console.log(`[set-version] Everything is at ${version}. Commit, then tag it v${version}.`);

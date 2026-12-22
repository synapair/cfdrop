#!/usr/bin/env node
/**
 * Builds the Windows app (WPF) and its installer:
 *
 *   src/native/release/cfdrop-app-windows-<arch>-setup.exe
 *
 *   --arch=x64|arm64|all   default: this computer's
 *   --app-only             build the program folder only, without the installer
 *
 * Needs Windows, the .NET 10 SDK, and Inno Setup 6. The .NET runtime is included, so users do not
 * have to install it.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildHost } from "./build-host.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const WINDOWS = join(ROOT, "src", "native", "windows");
const RELEASE = join(ROOT, "src", "native", "release");
const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const run = (command, args) => execFileSync(command, args, { stdio: "inherit" });

function findInnoSetup() {
  const folders = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].filter(Boolean);
  const compiler = folders.map((folder) => join(folder, "Inno Setup 6", "ISCC.exe")).find(existsSync);
  if (!compiler) throw new Error("Inno Setup 6 was not found (https://jrsoftware.org/isinfo.php).");
  return compiler;
}

function build(arch, appOnly) {
  const output = join(WINDOWS, "bin", "publish", arch);
  rmSync(output, { recursive: true, force: true });
  run("dotnet", [
    "publish", join(WINDOWS, "CFDrop.csproj"), "-c", "Release", "-r", `win-${arch}`, "--self-contained", "true",
    `-p:Version=${version}`, "-p:DebugType=none", "-o", output,
  ]);
  buildHost(`windows-${arch}`, join(output, "cfdrop-host.exe"));
  if (appOnly) {
    console.log(`Built ${output}`);
    return;
  }
  mkdirSync(RELEASE, { recursive: true });
  run(findInnoSetup(), [
    "/Q", `/DVersion=${version}`, `/DArch=${arch}`, `/DSourceDir=${output}`, `/DOutputDir=${RELEASE}`,
    join(WINDOWS, "packaging", "installer.iss"),
  ]);
  console.log(`Packaged ${join(RELEASE, `cfdrop-app-windows-${arch}-setup.exe`)}`);
}

const args = process.argv.slice(2);
const requested = args.find((arg) => arg.startsWith("--arch="))?.slice("--arch=".length) ?? process.arch;
for (const arch of requested === "all" ? ["x64", "arm64"] : [requested]) build(arch, args.includes("--app-only"));

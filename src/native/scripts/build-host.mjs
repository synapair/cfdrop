/**
 * Compiles the shared core (`src/native/host`) into `cfdrop-host`, a standalone executable the
 * native apps ship with. Uses the same Bun compiler as the CLI binaries.
 *
 *   node src/native/scripts/build-host.mjs --target=darwin-arm64 --out=<file>
 */

import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const TARGETS = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "windows-arm64", "windows-x64"];

export function buildHost(target, outFile) {
  if (!TARGETS.includes(target)) throw new Error(`Unknown target "${target}" (${TARGETS.join(", ")})`);
  mkdirSync(dirname(outFile), { recursive: true });
  const windows = target.startsWith("windows");
  const isCurrent = target === `${process.platform.replace("win32", "windows")}-${process.arch}`;
  execFileSync(
    join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "bun.cmd" : "bun"),
    [
      "build",
      join(ROOT, "src", "native", "host", "index.ts"),
      "--compile",
      "--minify",
      // Without --target Bun embeds itself; naming a target downloads that runtime first.
      ...(isCurrent ? [] : [`--target=bun-${target}`]),
      // No console window next to the app. Only settable when building on Windows.
      ...(windows && process.platform === "win32" ? ["--windows-hide-console"] : []),
      `--outfile=${outFile}`,
    ],
    { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"], shell: process.platform === "win32" },
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const option = (name) =>
    process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const out = option("out");
  if (!out) throw new Error("Usage: build-host.mjs --target=<os-arch> --out=<file>");
  buildHost(option("target") ?? `${process.platform.replace("win32", "windows")}-${process.arch}`, resolve(out));
}

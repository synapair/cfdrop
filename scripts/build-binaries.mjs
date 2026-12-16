#!/usr/bin/env node
/**
 * Cross-platform standalone executable builder for cf-drop.
 *
 * Steps:
 *   1. Compiles TypeScript (`tsc -p tsconfig.build.json`) to produce `dist/worker/gateway.js`
 *   2. Temporarily embeds the compiled Gateway Worker JS into `src/core/gateway-embedded.ts`
 *      so standalone binaries require zero external files at runtime
 *   3. Cross-compiles standalone binaries for macOS (arm64/x64), Linux (x64/arm64), and Windows (x64)
 *      via Bun (`bun build --compile`)
 *   4. Generates `dist/bin/SHA256SUMS.txt`
 *   5. Always restores `src/core/gateway-embedded.ts` cleanly in `finally`
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BIN_OUT_DIR = join(ROOT, "dist", "bin");
const EMBEDDED_MODULE_PATH = join(ROOT, "src", "core", "gateway-embedded.ts");
const COMPILED_GATEWAY_PATH = join(ROOT, "dist", "worker", "gateway.js");
const ENTRY_PATH = join(ROOT, "src", "cli", "bin-entry.ts");

const ALL_TARGETS = [
  { id: "darwin-arm64", bunTarget: "bun-darwin-arm64", outFile: "cf-drop-darwin-arm64" },
  { id: "darwin-x64", bunTarget: "bun-darwin-x64", outFile: "cf-drop-darwin-x64" },
  { id: "linux-x64", bunTarget: "bun-linux-x64", outFile: "cf-drop-linux-x64" },
  { id: "linux-arm64", bunTarget: "bun-linux-arm64", outFile: "cf-drop-linux-arm64" },
  { id: "windows-x64", bunTarget: "bun-windows-x64", outFile: "cf-drop-windows-x64.exe" },
];

function findLocalBin(name) {
  const ext = process.platform === "win32" ? ".cmd" : "";
  return join(ROOT, "node_modules", ".bin", `${name}${ext}`);
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function sha256File(filePath) {
  const buf = await readFile(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

async function main() {
  const filterArg = process.argv.find((a) => a.startsWith("--target="));
  const filterValue = filterArg ? filterArg.slice("--target=".length).trim() : "";
  const targets = filterValue
    ? ALL_TARGETS.filter((t) => t.id === filterValue || t.bunTarget === filterValue)
    : ALL_TARGETS;

  if (targets.length === 0) {
    console.error(
      `Unknown target "${filterValue}". Available: ${ALL_TARGETS.map((t) => t.id).join(", ")}`,
    );
    process.exit(1);
  }

  const tscBin = findLocalBin("tsc");
  const bunBin = findLocalBin("bun");

  console.log("1. Compiling TypeScript (dist/)...");
  execFileSync(tscBin, ["-p", join(ROOT, "tsconfig.build.json")], {
    cwd: ROOT,
    stdio: "inherit",
  });

  const rawGatewayJs = await readFile(COMPILED_GATEWAY_PATH, "utf8");
  const cleanedGatewayJs = rawGatewayJs.replace(/\/\/# sourceMappingURL=.*$/gm, "").trim();

  const originalEmbeddedModule = await readFile(EMBEDDED_MODULE_PATH, "utf8");
  await mkdir(BIN_OUT_DIR, { recursive: true });

  try {
    console.log("2. Embedding compiled Gateway Worker JS for self-contained binaries...");
    const generatedEmbedded = [
      "// AUTO-GENERATED DURING BINARY BUILD (restored automatically after build)",
      `export const EMBEDDED_GATEWAY_JS: string | null = ${JSON.stringify(cleanedGatewayJs)};`,
      "",
    ].join("\n");
    await writeFile(EMBEDDED_MODULE_PATH, generatedEmbedded, "utf8");

    console.log(`3. Building ${targets.length} cross-OS binary target(s) via Bun...\n`);
    const checksumLines = [];

    for (const target of targets) {
      const outPath = join(BIN_OUT_DIR, target.outFile);
      console.log(`   -> [${target.id}] ${target.outFile}`);
      execFileSync(
        bunBin,
        [
          "build",
          ENTRY_PATH,
          "--compile",
          "--minify",
          `--target=${target.bunTarget}`,
          `--outfile=${outPath}`,
        ],
        {
          cwd: ROOT,
          stdio: "inherit",
        },
      );

      const info = await stat(outPath);
      const hash = await sha256File(outPath);
      checksumLines.push(`${hash}  ${target.outFile}`);
      console.log(`      ✔ ${target.outFile} (${formatMB(info.size)})\n`);
    }

    const checksumPath = join(BIN_OUT_DIR, "SHA256SUMS.txt");
    await writeFile(checksumPath, `${checksumLines.join("\n")}\n`, "utf8");
    console.log(`4. Wrote checksums: ${checksumPath}`);
  } finally {
    await writeFile(EMBEDDED_MODULE_PATH, originalEmbeddedModule, "utf8");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

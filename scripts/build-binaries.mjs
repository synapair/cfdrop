#!/usr/bin/env node
/**
 * Cross-platform standalone CLI executable builder for CF Drop (`cfdrop`).
 *
 * Steps:
 *   1. Bundles the CF Drop Worker (`src/core/generated/worker-bundle.ts`) via `buildWorkerBundle()`
 *   2. Compiles TypeScript (`tsc -p tsconfig.build.json`)
 *   3. Cross-compiles standalone CLI binaries for macOS (arm64/x64), Linux (x64/arm64), and Windows (x64)
 *      via Bun (`bun build --compile`) without mutating any source files
 *   4. Optionally packages `.tar.gz` / `.zip` release archives (`--archive`) containing `cfdrop`/`cfdrop.exe`,
 *      `LICENSE`, and `README.md` for Homebrew, Scoop, WinGet, and AUR
 *   5. Generates `dist/bin/SHA256SUMS.txt`
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildWorkerBundle } from "./build-worker.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BIN_OUT_DIR = join(ROOT, "dist", "bin");
const ENTRY_PATH = join(ROOT, "src", "cli", "bin-entry.ts");

const ALL_TARGETS = [
  {
    id: "darwin-arm64",
    bunTarget: "bun-darwin-arm64",
    outFile: "cfdrop-darwin-arm64",
    archiveFile: "cfdrop-cli-darwin-arm64.tar.gz",
    binName: "cfdrop",
  },
  {
    id: "darwin-x64",
    bunTarget: "bun-darwin-x64",
    outFile: "cfdrop-darwin-x64",
    archiveFile: "cfdrop-cli-darwin-x64.tar.gz",
    binName: "cfdrop",
  },
  {
    id: "linux-x64",
    bunTarget: "bun-linux-x64",
    outFile: "cfdrop-linux-x64",
    archiveFile: "cfdrop-cli-linux-x64.tar.gz",
    binName: "cfdrop",
  },
  {
    id: "linux-arm64",
    bunTarget: "bun-linux-arm64",
    outFile: "cfdrop-linux-arm64",
    archiveFile: "cfdrop-cli-linux-arm64.tar.gz",
    binName: "cfdrop",
  },
  {
    id: "windows-x64",
    bunTarget: "bun-windows-x64",
    outFile: "cfdrop-windows-x64.exe",
    archiveFile: "cfdrop-cli-windows-x64.zip",
    binName: "cfdrop.exe",
  },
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

async function createTargetArchive(target, builtBinaryPath) {
  const stageDir = await mkdtemp(join(tmpdir(), `cfdrop-pkg-${target.id}-`));
  const archiveOutPath = join(BIN_OUT_DIR, target.archiveFile);
  try {
    const stagedBin = join(stageDir, target.binName);
    await copyFile(builtBinaryPath, stagedBin);
    if (!target.binName.endsWith(".exe")) {
      await chmod(stagedBin, 0o755);
    }
    await copyFile(join(ROOT, "LICENSE"), join(stageDir, "LICENSE"));
    await copyFile(join(ROOT, "README.md"), join(stageDir, "README.md"));

    await rm(archiveOutPath, { force: true });
    if (target.archiveFile.endsWith(".zip")) {
      execFileSync("zip", ["-q", "-j", archiveOutPath, stagedBin, join(stageDir, "LICENSE"), join(stageDir, "README.md")], {
        cwd: stageDir,
        stdio: "inherit",
      });
    } else {
      execFileSync("tar", ["-czf", archiveOutPath, "-C", stageDir, target.binName, "LICENSE", "README.md"], {
        cwd: stageDir,
        stdio: "inherit",
      });
    }
    return archiveOutPath;
  } finally {
    await rm(stageDir, { recursive: true, force: true });
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const createArchives = args.has("--archive");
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

  console.log("1. Bundling CF Drop Worker...");
  const { jsSize } = await buildWorkerBundle();
  console.log(`   ✔ Worker bundle ready (${(jsSize / 1024).toFixed(1)} KB)`);

  console.log("2. Compiling TypeScript (dist/)...");
  execFileSync(tscBin, ["-p", join(ROOT, "tsconfig.build.json")], {
    cwd: ROOT,
    stdio: "inherit",
  });

  await mkdir(BIN_OUT_DIR, { recursive: true });
  console.log(`3. Building ${targets.length} cross-OS CLI binary target(s) via Bun...\n`);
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
    console.log(`      ✔ ${target.outFile} (${formatMB(info.size)})`);

    if (createArchives) {
      const archivePath = await createTargetArchive(target, outPath);
      const archiveInfo = await stat(archivePath);
      const archiveHash = await sha256File(archivePath);
      checksumLines.push(`${archiveHash}  ${target.archiveFile}`);
      console.log(`      ✔ ${target.archiveFile} (${formatMB(archiveInfo.size)})`);
    }
    console.log("");
  }

  const checksumPath = join(BIN_OUT_DIR, "SHA256SUMS.txt");
  await writeFile(checksumPath, `${checksumLines.join("\n")}\n`, "utf8");
  console.log(`4. Wrote checksums: ${checksumPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

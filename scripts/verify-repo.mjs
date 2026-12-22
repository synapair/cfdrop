#!/usr/bin/env node
/**
 * Automated repository hygiene & release consistency verifier (`npm run verify`).
 *
 * Enforces:
 * 1. Zero Japanese / CJK characters in any tracked or source file outside `*i18n*` paths.
 * 2. Zero leftover legacy identifiers (`cfdrop-gateway`, `cf-drop-gateway`, `cfdrop-files`,
 *    `cfdrop-meta`, `cf-drop`) outside historical `CHANGELOG.md` entries.
 * 3. A pure 7-bit ASCII generated Worker bundle (`src/core/generated/worker-bundle.ts`).
 * 4. Strict version parity across root/workspace `package.json`, TypeScript constants,
 *    and package manager manifests.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "ui_dist",
  ".wrangler",
  "artifacts",
  "out",
  "release",
  ".build",
  "bin",
  "obj",
  "__pycache__",
]);

const IGNORED_FILES = new Set([
  ".cfdroprc.json",
  "cfdrop.config.json",
  "package-lock.json",
]);

const BINARY_EXTENSIONS = new Set([
  ".png",
  ".ico",
  ".icns",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".zip",
  ".gz",
  ".tgz",
  ".tar",
  ".exe",
  ".deb",
  ".rpm",
  ".apk",
  ".dmg",
  ".pdf",
]);

const JAPANESE_OR_CJK_RE = /[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fff\uff00-\uffef]/;
// Allow HTTP header `x-cfdrop-meta` / `X-cfdrop-Meta` while catching legacy KV title `cfdrop-meta`.
const LEGACY_NAMING_RE = /cf-?drop-gateway|cfdrop-files|(?<!x-)cfdrop-meta|\bcf-drop\b/;

function walkFiles(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walkFiles(join(dir, entry.name), acc);
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(entry.name)) continue;
      if (BINARY_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue;
      acc.push(join(dir, entry.name));
    }
  }
  return acc;
}

const errors = [];
const allFiles = walkFiles(ROOT);

for (const absPath of allFiles) {
  const relPath = relative(ROOT, absPath).replace(/\\/g, "/");
  // Skip verify script itself so regex literals don't self-match
  if (relPath === "scripts/verify-repo.mjs") continue;

  const content = readFileSync(absPath, "utf8");

  // 1. Zero Japanese / CJK outside `*i18n*`
  if (!/i18n/i.test(relPath) && JAPANESE_OR_CJK_RE.test(content)) {
    const lineNo = content.split("\n").findIndex((line) => JAPANESE_OR_CJK_RE.test(line)) + 1;
    errors.push(`[i18n-isolation] Non-ASCII Japanese/CJK text found outside i18n in ${relPath}:${lineNo}`);
  }

  // 2. Zero legacy resource/brand identifiers outside CHANGELOG.md
  if (relPath !== "CHANGELOG.md" && LEGACY_NAMING_RE.test(content)) {
    const lineNo = content.split("\n").findIndex((line) => LEGACY_NAMING_RE.test(line)) + 1;
    const match = content.match(LEGACY_NAMING_RE)?.[0] ?? "";
    errors.push(`[naming] Legacy identifier "${match}" found in ${relPath}:${lineNo}`);
  }
}

// 3. Generated Worker bundles must exist, be pure ASCII, and export default
for (const bundleRel of ["src/core/generated/worker-bundle.ts"]) {
  const abs = join(ROOT, bundleRel);
  if (!existsSync(abs)) {
    errors.push(`[worker-bundle] Missing generated bundle: ${bundleRel}`);
    continue;
  }
  const text = readFileSync(abs, "utf8");
  if (/[^\x00-\x7f]/.test(text)) {
    errors.push(`[worker-bundle] Non-ASCII byte detected in ${bundleRel}`);
  }
  if (!text.includes("export default")) {
    errors.push(`[worker-bundle] Missing "export default" in ${bundleRel}`);
  }
}

// 4. Version parity checks
const rootPkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const expectedVersion = rootPkg.version;

if (!/^(@[a-z0-9-]+\/)?cfdrop(-cli)?$/.test(rootPkg.name)) {
  errors.push(`[package] Root package.json name must match cfdrop or cfdrop-cli (got "${rootPkg.name}")`);
}

for (const wsPkgRel of ["src/ui/package.json", "src/web/package.json", "src/app/package.json"]) {
  const pkg = JSON.parse(readFileSync(join(ROOT, wsPkgRel), "utf8"));
  if (pkg.version !== expectedVersion) {
    errors.push(`[version] ${wsPkgRel} has version "${pkg.version}" (expected "${expectedVersion}")`);
  }
  const uiVersion = pkg.dependencies?.["@cfdrop/ui"] ?? pkg.devDependencies?.["@cfdrop/ui"];
  if (uiVersion && uiVersion !== expectedVersion) {
    errors.push(`[version] ${wsPkgRel} needs @cfdrop/ui "${uiVersion}" (expected "${expectedVersion}")`);
  }
}

const versionChecks = [
  {
    file: "src/core/generated/worker-bundle.ts",
    extract: (txt) => txt.match(/APP_VERSION = \\"([^"\\]+)\\"/)?.[1],
  },
  {
    file: "src/shared/constants.ts",
    extract: (txt) => txt.match(/APP_VERSION\s*=\s*"([^"]+)"/)?.[1],
  },
  {
    file: "packaging/homebrew/cfdrop.rb",
    optional: true,
    extract: (txt) => txt.match(/^\s*version\s+"([^"]+)"/m)?.[1],
  },
  {
    file: "packaging/homebrew/Casks/cfdrop.rb",
    optional: true,
    extract: (txt) => txt.match(/^\s*version\s+"([^"]+)"/m)?.[1],
  },
  {
    file: "packaging/scoop/cfdrop.json",
    optional: true,
    extract: (txt) => JSON.parse(txt).version,
  },
  {
    file: "packaging/winget/synapair.cfdrop.yaml",
    optional: true,
    extract: (txt) => txt.match(/^PackageVersion:\s*(\S+)/m)?.[1],
  },
  {
    file: "packaging/aur/PKGBUILD",
    optional: true,
    extract: (txt) => txt.match(/^pkgver=(\S+)/m)?.[1],
  },
  {
    file: "packaging/nfpm/nfpm.yaml",
    optional: true,
    extract: (txt) => txt.match(/^version:\s*"([^"]+)"/m)?.[1],
  },
  {
    file: "flake.nix",
    optional: true,
    extract: (txt) => txt.match(/version\s*=\s*"([^"]+)"/)?.[1],
  },
];

for (const check of versionChecks) {
  const abs = join(ROOT, check.file);
  if (!existsSync(abs)) {
    if (!check.optional) {
      errors.push(`[version] Missing required file: ${check.file}`);
    }
    continue;
  }
  const actual = check.extract(readFileSync(abs, "utf8"));
  if (actual !== expectedVersion) {
    errors.push(
      `[version] ${check.file} has version "${actual ?? "unknown"}" (expected "${expectedVersion}")`,
    );
  }
}

if (errors.length > 0) {
  console.error(`Repository verification failed with ${errors.length} issue(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `[verify-repo] OK — ${allFiles.length} files audited, version v${expectedVersion}, zero stray Japanese, naming unified (CF Drop / cfdrop).`,
);

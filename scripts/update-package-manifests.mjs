#!/usr/bin/env node
/**
 * Release manifest updater for CF Drop (`cfdrop`).
 *
 * Updates version strings and SHA-256 hashes across:
 *   - Homebrew Formula (`packaging/homebrew/cfdrop.rb`)
 *   - Homebrew Cask (`packaging/homebrew/Casks/cfdrop.rb`)
 *   - Scoop (`packaging/scoop/cfdrop.json`)
 *   - WinGet (`packaging/winget/synapair.cfdrop*.yaml`)
 *   - Arch Linux AUR (`packaging/aur/PKGBUILD` & `packaging/aur/.SRCINFO`)
 *   - nFPM (`packaging/nfpm/nfpm.yaml`)
 *   - Nix Flake (`flake.nix`)
 *
 * Usage:
 *   node scripts/update-package-manifests.mjs [--version=0.2.0] [--checksums=artifacts/SHA256SUMS.txt]
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(__dirname, "..");
const ZERO_HASH = "0".repeat(64);

/**
 * Parse a standard `SHA256SUMS.txt` file (`<hex>  <filename>`).
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseSha256Sums(text) {
  /** @type {Record<string, string>} */
  const map = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (match) {
      const hash = match[1].toLowerCase();
      const fileName = match[2].trim().replace(/^.*\//, "");
      map[fileName] = hash;
    }
  }
  return map;
}

/**
 * Update all package manager manifests inside `rootDir`.
 * @param {{ rootDir?: string; version: string; checksums?: Record<string, string> }} opts
 */
export function updatePackageManifests({ rootDir = DEFAULT_ROOT, version, checksums = {} }) {
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
    throw new Error(`Invalid semantic version: "${version}"`);
  }

  const hashFor = (assetName, fallback = ZERO_HASH) => checksums[assetName] ?? fallback;

  // 1. Homebrew Formula (`packaging/homebrew/cfdrop.rb`)
  const brewFormulaPath = join(rootDir, "packaging", "homebrew", "cfdrop.rb");
  if (existsSync(brewFormulaPath)) {
    const prev = readFileSync(brewFormulaPath, "utf8");
    const existingHashes = [...prev.matchAll(/sha256\s+"([a-f0-9]{64})"/g)].map((m) => m[1]);
    const darwinArm = hashFor("cfdrop-cli-darwin-arm64.tar.gz", existingHashes[0]);
    const darwinX64 = hashFor("cfdrop-cli-darwin-x64.tar.gz", existingHashes[1]);
    const linuxArm = hashFor("cfdrop-cli-linux-arm64.tar.gz", existingHashes[2]);
    const linuxX64 = hashFor("cfdrop-cli-linux-x64.tar.gz", existingHashes[3]);

    const formula = `class Cfdrop < Formula
  desc "CF Drop — BYOA static file hosting & sharing on Cloudflare Workers, R2, and KV"
  homepage "https://github.com/synapair/cfdrop"
  version "${version}"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-cli-darwin-arm64.tar.gz"
      sha256 "${darwinArm}"
    else
      url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-cli-darwin-x64.tar.gz"
      sha256 "${darwinX64}"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-cli-linux-arm64.tar.gz"
      sha256 "${linuxArm}"
    else
      url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-cli-linux-x64.tar.gz"
      sha256 "${linuxX64}"
    end
  end

  def install
    bin.install "cfdrop"
  end

  test do
    assert_match "CF Drop (cfdrop) v#{version}", shell_output("#{bin}/cfdrop --version")
  end
end
`;
    writeFileSync(brewFormulaPath, formula, "utf8");
  }

  // 2. Homebrew Cask (`packaging/homebrew/Casks/cfdrop.rb`)
  const brewCaskPath = join(rootDir, "packaging", "homebrew", "Casks", "cfdrop.rb");
  if (existsSync(brewCaskPath)) {
    const prev = readFileSync(brewCaskPath, "utf8");
    const prevArm = prev.match(/arm:\s+"([a-f0-9]{64})"/)?.[1];
    const prevIntel = prev.match(/intel:\s+"([a-f0-9]{64})"/)?.[1];
    const appArm = hashFor("cfdrop-app-darwin-arm64.app.zip", prevArm);
    const appX64 = hashFor("cfdrop-app-darwin-x64.app.zip", prevIntel);

    const cask = `cask "cfdrop" do
  arch arm: "arm64", intel: "x64"

  version "${version}"
  sha256 arm:   "${appArm}",
         intel: "${appX64}"

  url "https://github.com/synapair/cfdrop/releases/download/v#{version}/cfdrop-app-darwin-#{arch}.app.zip"
  name "CF Drop"
  desc "BYOA static file hosting & sharing on Cloudflare Workers, R2, and Workers KV"
  homepage "https://github.com/synapair/cfdrop"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :monterey"

  app "CF Drop.app"

  # Finder Quick Actions the app registers on first launch.
  uninstall delete: [
    "~/Library/Services/CF Drop - Open.workflow",
    "~/Library/Services/CF Drop - Share.workflow",
  ]

  zap trash: [
    "~/.config/cfdrop",
    "~/Library/Application Support/CF Drop",
  ]
end
`;
    writeFileSync(brewCaskPath, cask, "utf8");
  }

  // 3. Scoop (`packaging/scoop/cfdrop.json`)
  const scoopPath = join(rootDir, "packaging", "scoop", "cfdrop.json");
  if (existsSync(scoopPath)) {
    const prev = JSON.parse(readFileSync(scoopPath, "utf8"));
    const prevWinHash = prev?.architecture?.["64bit"]?.hash ?? ZERO_HASH;
    const winZipHash = hashFor("cfdrop-cli-windows-x64.zip", prevWinHash);
    prev.version = version;
    prev.architecture["64bit"].url =
      `https://github.com/synapair/cfdrop/releases/download/v${version}/cfdrop-cli-windows-x64.zip`;
    prev.architecture["64bit"].hash = winZipHash;
    writeFileSync(scoopPath, `${JSON.stringify(prev, null, 2)}\n`, "utf8");
  }

  // 4. WinGet (`packaging/winget/synapair.cfdrop*.yaml`)
  const wingetDir = join(rootDir, "packaging", "winget");
  const wingetVersionPath = join(wingetDir, "synapair.cfdrop.yaml");
  const wingetInstallerPath = join(wingetDir, "synapair.cfdrop.installer.yaml");
  const wingetLocalePath = join(wingetDir, "synapair.cfdrop.locale.en-US.yaml");

  if (existsSync(wingetVersionPath)) {
    const txt = readFileSync(wingetVersionPath, "utf8").replace(
      /^PackageVersion:\s*\S+/m,
      `PackageVersion: ${version}`,
    );
    writeFileSync(wingetVersionPath, txt, "utf8");
  }
  if (existsSync(wingetLocalePath)) {
    const txt = readFileSync(wingetLocalePath, "utf8").replace(
      /^PackageVersion:\s*\S+/m,
      `PackageVersion: ${version}`,
    );
    writeFileSync(wingetLocalePath, txt, "utf8");
  }
  if (existsSync(wingetInstallerPath)) {
    const prev = readFileSync(wingetInstallerPath, "utf8");
    const prevSha = prev.match(/InstallerSha256:\s*([a-fA-F0-9]{64})/)?.[1]?.toLowerCase() ?? ZERO_HASH;
    const winSha = hashFor("cfdrop-cli-windows-x64.zip", prevSha);
    const next = prev
      .replace(/^PackageVersion:\s*\S+/m, `PackageVersion: ${version}`)
      .replace(
        /InstallerUrl:\s*\S+/,
        `InstallerUrl: https://github.com/synapair/cfdrop/releases/download/v${version}/cfdrop-cli-windows-x64.zip`,
      )
      .replace(/InstallerSha256:\s*\S+/, `InstallerSha256: ${winSha}`);
    writeFileSync(wingetInstallerPath, next, "utf8");
  }

  // 5. Arch Linux AUR (`packaging/aur/PKGBUILD` & `.SRCINFO`)
  const aurPkgbuildPath = join(rootDir, "packaging", "aur", "PKGBUILD");
  const aurSrcinfoPath = join(rootDir, "packaging", "aur", ".SRCINFO");
  if (existsSync(aurPkgbuildPath)) {
    const prev = readFileSync(aurPkgbuildPath, "utf8");
    const prevX64 = prev.match(/sha256sums_x86_64=\('([a-f0-9]{64})'\)/)?.[1] ?? ZERO_HASH;
    const prevArm = prev.match(/sha256sums_aarch64=\('([a-f0-9]{64})'\)/)?.[1] ?? ZERO_HASH;
    const linuxX64 = hashFor("cfdrop-cli-linux-x64.tar.gz", prevX64);
    const linuxArm = hashFor("cfdrop-cli-linux-arm64.tar.gz", prevArm);

    const nextPkgbuild = prev
      .replace(/^pkgver=\S+/m, `pkgver=${version}`)
      .replace(/sha256sums_x86_64=\('[a-f0-9]{64}'\)/, `sha256sums_x86_64=('${linuxX64}')`)
      .replace(/sha256sums_aarch64=\('[a-f0-9]{64}'\)/, `sha256sums_aarch64=('${linuxArm}')`);
    writeFileSync(aurPkgbuildPath, nextPkgbuild, "utf8");

    if (existsSync(aurSrcinfoPath)) {
      const srcinfo = `pkgbase = cfdrop-bin
\tpkgdesc = CF Drop — BYOA static file hosting & sharing on Cloudflare Workers, R2, and Workers KV
\tpkgver = ${version}
\tpkgrel = 1
\turl = https://github.com/synapair/cfdrop
\tarch = x86_64
\tarch = aarch64
\tlicense = MIT
\tprovides = cfdrop
\tconflicts = cfdrop
\tsource_x86_64 = cfdrop-cli-linux-x64-${version}.tar.gz::https://github.com/synapair/cfdrop/releases/download/v${version}/cfdrop-cli-linux-x64.tar.gz
\tsha256sums_x86_64 = ${linuxX64}
\tsource_aarch64 = cfdrop-cli-linux-arm64-${version}.tar.gz::https://github.com/synapair/cfdrop/releases/download/v${version}/cfdrop-cli-linux-arm64.tar.gz
\tsha256sums_aarch64 = ${linuxArm}

pkgname = cfdrop-bin
`;
      writeFileSync(aurSrcinfoPath, srcinfo, "utf8");
    }
  }

  // 6. nFPM (`packaging/nfpm/nfpm.yaml`)
  const nfpmPath = join(rootDir, "packaging", "nfpm", "nfpm.yaml");
  if (existsSync(nfpmPath)) {
    const txt = readFileSync(nfpmPath, "utf8").replace(
      /^version:\s*"[^"]+"/m,
      `version: "${version}"`,
    );
    writeFileSync(nfpmPath, txt, "utf8");
  }

  // 7. Nix Flake (`flake.nix`)
  const flakePath = join(rootDir, "flake.nix");
  if (existsSync(flakePath)) {
    const txt = readFileSync(flakePath, "utf8").replace(
      /version\s*=\s*"[^"]+";/,
      `version = "${version}";`,
    );
    writeFileSync(flakePath, txt, "utf8");
  }
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const versionArg = process.argv.find((a) => a.startsWith("--version="));
  const checksumsArg = process.argv.find((a) => a.startsWith("--checksums="));

  const pkg = JSON.parse(readFileSync(join(DEFAULT_ROOT, "package.json"), "utf8"));
  const version = (versionArg ? versionArg.slice("--version=".length).trim() : pkg.version).replace(
    /^v/,
    "",
  );
  const checksumsPath = checksumsArg ? resolve(checksumsArg.slice("--checksums=".length).trim()) : "";
  const checksums =
    checksumsPath && existsSync(checksumsPath)
      ? parseSha256Sums(readFileSync(checksumsPath, "utf8"))
      : {};

  updatePackageManifests({ rootDir: DEFAULT_ROOT, version, checksums });
  console.log(
    `[update-package-manifests] Stamped version v${version} (${Object.keys(checksums).length} checksum(s)) across package manifests.`,
  );
}

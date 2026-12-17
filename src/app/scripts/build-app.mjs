#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import { chmod, copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const NATIVE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(NATIVE_ROOT, "../..");
const OUT_DIR = join(NATIVE_ROOT, "dist");
const EMBED_GATEWAY_PATH = join(NATIVE_ROOT, "internal", "assets", "gateway.js");

function findBin(name) {
  const ext = process.platform === "win32" ? ".cmd" : "";
  return join(REPO_ROOT, "node_modules", ".bin", `${name}${ext}`);
}

async function syncGatewayAsset() {
  const tscBin = findBin("tsc");
  execFileSync(tscBin, ["-p", join(REPO_ROOT, "tsconfig.build.json")], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
  const compiled = await readFile(join(REPO_ROOT, "dist", "worker", "gateway.js"), "utf8");
  const cleaned = compiled.replace(/\/\/# sourceMappingURL=.*$/gm, "").trim() + "\n";
  await writeFile(EMBED_GATEWAY_PATH, cleaned, "utf8");
}

async function buildRenderer() {
  const viteBin = findBin("vite");
  execFileSync(viteBin, ["build"], {
    cwd: NATIVE_ROOT,
    stdio: "inherit",
  });
}

function buildGoTarget(target) {
  const env = { ...process.env };
  let outName = "cfdrop";
  let ldflags = "-s -w";

  if (target === "darwin-arm64") {
    env.GOOS = "darwin";
    env.GOARCH = "arm64";
    env.CGO_ENABLED = "1";
    outName = "cfdrop-darwin-arm64";
  } else if (target === "darwin-x64") {
    env.GOOS = "darwin";
    env.GOARCH = "amd64";
    env.CGO_ENABLED = "1";
    outName = "cfdrop-darwin-x64";
  } else if (target === "windows-amd64") {
    env.GOOS = "windows";
    env.GOARCH = "amd64";
    env.CGO_ENABLED = "0";
    ldflags = "-s -w -H=windowsgui";
    outName = "cfdrop-windows-amd64.exe";
  } else if (target === "windows-arm64") {
    env.GOOS = "windows";
    env.GOARCH = "arm64";
    env.CGO_ENABLED = "0";
    ldflags = "-s -w -H=windowsgui";
    outName = "cfdrop-windows-arm64.exe";
  } else if (target === "linux-amd64") {
    env.GOOS = "linux";
    env.GOARCH = "amd64";
    env.CGO_ENABLED = process.platform === "linux" ? "1" : "0";
    outName = "cfdrop-linux-amd64";
  } else if (target === "linux-arm64") {
    env.GOOS = "linux";
    env.GOARCH = "arm64";
    env.CGO_ENABLED = process.platform === "linux" ? "1" : "0";
    outName = "cfdrop-linux-arm64";
  } else if (process.platform === "win32") {
    ldflags = "-s -w -H=windowsgui";
    outName = "cfdrop.exe";
  }

  const outPath = join(OUT_DIR, outName);
  execFileSync("go", ["build", `-ldflags=${ldflags}`, "-o", outPath, "./cmd/cfdrop"], {
    cwd: NATIVE_ROOT,
    env,
    stdio: "inherit",
  });
  return outPath;
}

async function bundleDarwinApp(binaryPath) {
  const appDir = join(OUT_DIR, "cfdrop.app");
  const contentsDir = join(appDir, "Contents");
  const macosDir = join(contentsDir, "MacOS");
  const resourcesDir = join(contentsDir, "Resources");
  await mkdir(macosDir, { recursive: true });
  await mkdir(resourcesDir, { recursive: true });
  await copyFile(
    join(NATIVE_ROOT, "packaging", "darwin", "Info.plist"),
    join(contentsDir, "Info.plist"),
  );
  await copyFile(
    join(NATIVE_ROOT, "packaging", "darwin", "AppIcon.icns"),
    join(resourcesDir, "AppIcon.icns"),
  );
  const targetBin = join(macosDir, "cfdrop");
  await copyFile(binaryPath, targetBin);
  await chmod(targetBin, 0o755);
  return appDir;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const targetArg = process.argv.find((a) => a.startsWith("--target="));
  const target = targetArg ? targetArg.slice("--target=".length).trim() : "host";

  await mkdir(OUT_DIR, { recursive: true });
  await syncGatewayAsset();
  await buildRenderer();

  const binPath = buildGoTarget(target);
  const info = await stat(binPath);
  const sizeMB = (info.size / (1024 * 1024)).toFixed(2);
  console.log(`\nBuilt native binary: ${binPath} (${sizeMB} MB)`);

  if (target === "host" && process.platform === "darwin") {
    const appDir = await bundleDarwinApp(binPath);
    console.log(`Packaged macOS app bundle: ${appDir}`);
  }

  if (args.has("--run") && target === "host") {
    const child = spawn(binPath, [], { stdio: "inherit", detached: false });
    child.on("exit", (code) => process.exit(code ?? 0));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

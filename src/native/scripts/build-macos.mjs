#!/usr/bin/env node
/**
 * Builds and packages the macOS app:
 *
 *   src/native/release/cfdrop-app-darwin-<arch>.app.zip and .dmg
 *
 *   --arch=arm64|x64|all   default: this Mac's
 *   --app-only             leave "CF Drop.app" in the build folder and make no archives
 *   --run                  like --app-only, then open the app
 *
 * Needs the Xcode Command Line Tools. Everything is built in ~/Library/Caches/cfdrop-native,
 * because signing fails on network volumes.
 */

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_CATALOGS } from "../../shared/app-i18n/index.ts";
import { buildHost } from "./build-host.mjs";
import { buildMacExtensions } from "./build-mac-extensions.mjs";
import { clearFinderInfo } from "./clear-finder-info.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const PACKAGE = join(ROOT, "src", "native", "macos");
const RELEASE = join(ROOT, "src", "native", "release");
const CACHE = join(homedir(), "Library", "Caches", "cfdrop-native");
const args = process.argv.slice(2);
const run = (command, params, options = {}) =>
  execFileSync(command, params, { stdio: ["ignore", "inherit", "inherit"], ...options });

/**
 * SDKs from macOS 27 on need compiler plugins that only the full Xcode has. With just the
 * Command Line Tools, use the newest SDK 26 they include.
 */
function buildEnvironment() {
  const tools = "/Library/Developer/CommandLineTools";
  const active = execFileSync("xcode-select", ["-p"], { encoding: "utf8" }).trim();
  if (process.env.SDKROOT || active !== tools) return process.env;
  const sdk = readdirSync(join(tools, "SDKs"))
    .filter((name) => /^MacOSX26\.\d+\.sdk$/.test(name))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .at(-1);
  return sdk ? { ...process.env, SDKROOT: join(tools, "SDKs", sdk) } : process.env;
}

function infoPlist(version) {
  const { version: _, ...entries } = {
    version,
    CFBundleDevelopmentRegion: "en",
    CFBundleDisplayName: "CF Drop",
    CFBundleExecutable: "CFDrop",
    CFBundleIconFile: "AppIcon",
    CFBundleIdentifier: "dev.cfdrop.app",
    CFBundleInfoDictionaryVersion: "6.0",
    CFBundleName: "CF Drop",
    CFBundlePackageType: "APPL",
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    LSApplicationCategoryType: "public.app-category.utilities",
    LSMinimumSystemVersion: "13.0",
    NSHumanReadableCopyright: "Copyright (c) 2026 Synapair. MIT License.",
    NSPrincipalClass: "NSApplication",
  };
  const strings = Object.entries(entries)
    .map(([key, value]) => `\t<key>${key}</key>\n\t<string>${value}</string>`)
    .join("\n");
  const languages = Object.keys(APP_CATALOGS)
    .map((code) => `\t\t<string>${code === "zh" ? "zh-Hans" : code}</string>`)
    .join("\n");
  // The document type lets Finder offer CF Drop in "Open With" for any file, and the Dock icon
  // accept dropped files.
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${strings}
	<key>CFBundleLocalizations</key>
	<array>
${languages}
	</array>
	<key>NSHighResolutionCapable</key>
	<true/>
	<key>CFBundleDocumentTypes</key>
	<array>
		<dict>
			<key>CFBundleTypeName</key>
			<string>All Files</string>
			<key>CFBundleTypeRole</key>
			<string>Viewer</string>
			<key>LSHandlerRank</key>
			<string>Alternate</string>
			<key>LSItemContentTypes</key>
			<array>
				<string>public.data</string>
				<string>public.item</string>
			</array>
		</dict>
	</array>
</dict>
</plist>
`;
}

function buildApp(arch) {
  const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const swiftArch = arch === "x64" ? "x86_64" : "arm64";
  const swiftArgs = [
    "build", "-c", "release", "--package-path", PACKAGE, "--arch", swiftArch,
    "--scratch-path", join(CACHE, "swift"),
  ];
  const env = buildEnvironment();
  run("swift", swiftArgs, { env });
  const binDir = execFileSync("swift", [...swiftArgs, "--show-bin-path"], { encoding: "utf8", env }).trim();

  const app = join(CACHE, arch, "CF Drop.app");
  const contents = join(app, "Contents");
  rmSync(app, { recursive: true, force: true });
  mkdirSync(join(contents, "MacOS"), { recursive: true });
  mkdirSync(join(contents, "Resources"));
  writeFileSync(join(contents, "Info.plist"), infoPlist(version));
  copyFileSync(join(ROOT, "src", "app", "build", "icon.icns"), join(contents, "Resources", "AppIcon.icns"));
  copyFileSync(join(binDir, "CFDrop"), join(contents, "MacOS", "CFDrop"));
  buildHost(`darwin-${arch}`, join(contents, "MacOS", "cfdrop-host"));
  buildMacExtensions(join(contents, "PlugIns"));

  // Ad-hoc signatures, from the inside out, so Apple Silicon runs the app. The extensions are
  // already signed with their sandbox entitlement.
  const sign = (path) => run("codesign", ["--force", "--sign", "-", "--timestamp=none", path]);
  sign(join(contents, "MacOS", "cfdrop-host"));
  sign(app);
  run("codesign", ["--verify", "--deep", "--strict", app]);
  return app;
}

function archive(app, arch) {
  mkdirSync(RELEASE, { recursive: true });
  const name = join(RELEASE, `cfdrop-app-darwin-${arch}`);
  for (const file of [`${name}.app.zip`, `${name}.dmg`]) rmSync(file, { force: true });
  run("ditto", ["-c", "-k", "--keepParent", app, `${name}.app.zip`]);
  const applications = join(dirname(app), "Applications");
  if (!existsSync(applications)) symlinkSync("/Applications", applications);
  // `hdiutil create -srcfolder` mounts the image while filling it, which can hang on CI
  // runners. These steps only write files.
  const image = join(CACHE, `${arch}.dmg`);
  const uncompressed = join(CACHE, `${arch}-uncompressed.dmg`);
  for (const file of [image, uncompressed]) rmSync(file, { force: true });
  const hdiutil = (...params) => run("hdiutil", params, { timeout: 5 * 60_000 });
  hdiutil("makehybrid", "-quiet", "-hfs", "-hfs-volume-name", "CF Drop", "-o", uncompressed, dirname(app));
  clearFinderInfo(uncompressed);
  hdiutil("convert", uncompressed, "-quiet", "-format", "UDZO", "-o", image);
  hdiutil("verify", "-quiet", image);
  copyFileSync(image, `${name}.dmg`);
  for (const file of [image, uncompressed]) rmSync(file);
  console.log(`Packaged ${name}.app.zip and .dmg`);
}

const requested = args.find((arg) => arg.startsWith("--arch="))?.slice("--arch=".length) ?? process.arch;
for (const arch of requested === "all" ? ["arm64", "x64"] : [requested]) {
  const app = buildApp(arch);
  if (args.includes("--run")) run("open", [app]);
  if (args.includes("--run") || args.includes("--app-only")) console.log(`Built ${app}`);
  else archive(app, arch);
}

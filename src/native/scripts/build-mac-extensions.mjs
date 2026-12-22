#!/usr/bin/env node
/**
 * Builds the Finder Quick Action extensions from macos/QuickActions:
 *
 *   CF Drop Share.appex   "Share with CF Drop"
 *   CF Drop Open.appex    "Open in CF Drop"
 *
 * They belong in `CF Drop.app/Contents/PlugIns`. Usage: `build-mac-extensions.mjs --out=<folder>`,
 * or `buildMacExtensions(folder)` from build-macos.mjs.
 * Each one is a universal (arm64 + x86_64) binary, ad-hoc signed with the App Sandbox
 * entitlement that macOS requires of app extensions. Menu titles come from the app's i18n
 * catalogs and follow the macOS language.
 *
 * Needs the Xcode Command Line Tools (swiftc, lipo, codesign). Does nothing on other platforms.
 */

import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_CATALOGS } from "../../shared/app-i18n/index.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const SOURCES = join(ROOT, "src", "native", "macos", "QuickActions");
const SOURCE = join(SOURCES, "QuickAction.swift");
/** Template glyphs from `npm run icons`; the "Template" suffix makes macOS tint them. */
const GLYPHS = ["QuickActionTemplate.png", "QuickActionTemplate@2x.png"];
const MIN_MACOS = "13.0";

/** App locale -> macOS .lproj folder. */
const LPROJ = { en: "en", de: "de", es: "es", fr: "fr", ja: "ja", ko: "ko", zh: "zh-Hans" };

const EXTENSIONS = [
  { action: "share", bundle: "CF Drop Share", executable: "CFDropShare", labelKey: "integration.share" },
  { action: "open", bundle: "CF Drop Open", executable: "CFDropOpen", labelKey: "integration.open" },
];

const run = (command, args) => execFileSync(command, args, { stdio: ["ignore", "ignore", "inherit"] });

const xml = (value) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** `.strings` files are UTF-8 with quoted keys and values. */
const strings = (entries) =>
  Object.entries(entries)
    .map(([key, value]) => `"${key}" = "${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}";`)
    .join("\n") + "\n";

function infoPlist({ action, executable, label }, version) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleDevelopmentRegion</key>
	<string>en</string>
	<key>CFBundleDisplayName</key>
	<string>${xml(label)}</string>
	<key>CFBundleExecutable</key>
	<string>${executable}</string>
	<key>CFBundleIdentifier</key>
	<string>dev.cfdrop.app.${action}-action</string>
	<key>CFBundleInfoDictionaryVersion</key>
	<string>6.0</string>
	<key>CFBundleName</key>
	<string>${xml(label)}</string>
	<key>CFBundlePackageType</key>
	<string>XPC!</string>
	<key>CFBundleShortVersionString</key>
	<string>${version}</string>
	<key>CFBundleSupportedPlatforms</key>
	<array>
		<string>MacOSX</string>
	</array>
	<key>CFBundleVersion</key>
	<string>${version}</string>
	<key>CFDropAction</key>
	<string>${action}</string>
	<key>LSMinimumSystemVersion</key>
	<string>${MIN_MACOS}</string>
	<key>NSExtension</key>
	<dict>
		<key>NSExtensionAttributes</key>
		<dict>
			<key>NSExtensionActivationRule</key>
			<string>SUBQUERY(extensionItems, $item, SUBQUERY($item.attachments, $file, ANY $file.registeredTypeIdentifiers UTI-CONFORMS-TO "public.item").@count &gt;= 1).@count &gt;= 1</string>
			<key>NSExtensionServiceAllowsFinderPreviewItem</key>
			<true/>
			<key>NSExtensionServiceAllowsTouchBarItem</key>
			<false/>
			<key>NSExtensionServiceFinderPreviewIconName</key>
			<string>QuickActionTemplate</string>
			<key>NSExtensionServiceRoleType</key>
			<string>NSExtensionServiceRoleTypeViewer</string>
		</dict>
		<key>NSExtensionPointIdentifier</key>
		<string>com.apple.services</string>
		<key>NSExtensionPrincipalClass</key>
		<string>QuickActionHandler</string>
	</dict>
</dict>
</plist>
`;
}

const ENTITLEMENTS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.security.app-sandbox</key>
	<true/>
</dict>
</plist>
`;

export function buildMacExtensions(outDir) {
  const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  // Built and signed on the local disk: signing fails on network volumes.
  const work = mkdtempSync(join(tmpdir(), "cfdrop-extensions-"));
  const entitlements = join(work, "extension.entitlements");
  writeFileSync(entitlements, ENTITLEMENTS);

  for (const extension of EXTENSIONS) {
    const label = APP_CATALOGS.en[extension.labelKey];
    const contents = join(work, `${extension.bundle}.appex`, "Contents");
    const macos = join(contents, "MacOS");
    const resources = join(contents, "Resources");
    mkdirSync(macos, { recursive: true });
    mkdirSync(resources, { recursive: true });

    writeFileSync(join(contents, "Info.plist"), infoPlist({ ...extension, label }, version));
    for (const [locale, lproj] of Object.entries(LPROJ)) {
      const title = APP_CATALOGS[locale][extension.labelKey];
      mkdirSync(join(resources, `${lproj}.lproj`), { recursive: true });
      writeFileSync(
        join(resources, `${lproj}.lproj`, "InfoPlist.strings"),
        strings({ CFBundleDisplayName: title, CFBundleName: title }),
      );
    }
    for (const glyph of GLYPHS) copyFileSync(join(SOURCES, glyph), join(resources, glyph));

    const slices = ["arm64", "x86_64"].map((arch) => {
      const output = join(work, `${extension.executable}-${arch}`);
      run("xcrun", [
        "swiftc",
        "-Osize",
        "-parse-as-library",
        "-swift-version",
        "5",
        // The code needs no back-deployment shims; skipping them also lets an arm64-only
        // toolchain link the x86_64 slice.
        "-runtime-compatibility-version",
        "none",
        "-application-extension",
        "-module-name",
        extension.executable,
        "-target",
        `${arch}-apple-macos${MIN_MACOS}`,
        "-sdk",
        execFileSync("xcrun", ["--sdk", "macosx", "--show-sdk-path"], { encoding: "utf8" }).trim(),
        "-Xlinker",
        "-e",
        "-Xlinker",
        "_NSExtensionMain",
        "-o",
        output,
        SOURCE,
      ]);
      return output;
    });
    run("lipo", ["-create", ...slices, "-output", join(macos, extension.executable)]);
    for (const slice of slices) rmSync(slice);

    run("codesign", [
      "--force",
      "--sign",
      "-",
      "--entitlements",
      entitlements,
      "--timestamp=none",
      join(work, `${extension.bundle}.appex`),
    ]);
  }
  rmSync(entitlements);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(work, outDir, { recursive: true });
  rmSync(work, { recursive: true, force: true });
  console.log(`[mac-extensions] Built ${EXTENSIONS.map((e) => `${e.bundle}.appex`).join(", ")}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv.find((arg) => arg.startsWith("--out="))?.slice("--out=".length);
  if (process.platform !== "darwin") console.log("[mac-extensions] Skipped (macOS only).");
  else if (!out) throw new Error("Usage: build-mac-extensions.mjs --out=<folder>");
  else buildMacExtensions(resolve(out));
}

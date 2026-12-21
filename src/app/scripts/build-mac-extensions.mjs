#!/usr/bin/env node
/**
 * Builds the Finder Quick Action extensions from native/macos/QuickAction.swift:
 *
 *   out/mac-extensions/CF Drop Share.appex   "Share with CF Drop"
 *   out/mac-extensions/CF Drop Open.appex    "Open in CF Drop"
 *
 * electron-builder copies them into `CF Drop.app/Contents/PlugIns` (see electron-builder.yml).
 * Each one is a universal (arm64 + x86_64) binary, ad-hoc signed with the App Sandbox
 * entitlement that macOS requires of app extensions. Menu titles come from the app's i18n
 * catalogs and follow the macOS language.
 *
 * Needs the Xcode Command Line Tools (swiftc, lipo, codesign). Does nothing on other platforms.
 */

import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_CATALOGS } from "../../shared/app-i18n/index.ts";

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(APP_ROOT, "out", "mac-extensions");
const SOURCE = join(APP_ROOT, "native", "macos", "QuickAction.swift");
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

function build() {
  const { version } = JSON.parse(readFileSync(join(APP_ROOT, "package.json"), "utf8"));
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  const entitlements = join(OUT_DIR, "extension.entitlements");
  writeFileSync(entitlements, ENTITLEMENTS);

  for (const extension of EXTENSIONS) {
    const label = APP_CATALOGS.en[extension.labelKey];
    const contents = join(OUT_DIR, `${extension.bundle}.appex`, "Contents");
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
    for (const glyph of GLYPHS) copyFileSync(join(APP_ROOT, "native", "macos", glyph), join(resources, glyph));

    const slices = ["arm64", "x86_64"].map((arch) => {
      const output = join(OUT_DIR, `${extension.executable}-${arch}`);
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
      join(OUT_DIR, `${extension.bundle}.appex`),
    ]);
  }
  rmSync(entitlements);
  console.log(`[mac-extensions] Built ${EXTENSIONS.map((e) => `${e.bundle}.appex`).join(", ")}`);
}

if (process.platform === "darwin") {
  build();
} else {
  console.log("[mac-extensions] Skipped (macOS only).");
}

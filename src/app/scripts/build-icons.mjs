#!/usr/bin/env node
/**
 * Regenerates the app icons in `build/` from `packaging/app-icon.svg`:
 *   build/icon.icns (macOS), build/icon.ico (Windows), build/icon.png (Linux, 512 px).
 *
 * macOS gets the artwork fitted to Apple's icon grid: an 824 px body with continuous
 * ("squircle") corners on a 1024 px canvas. macOS 26 puts icons that do not match this shape
 * on a light backing plate, which looks like a white frame in the Dock.
 *
 * Edit the SVG, then run `npm run icons` (in src/app). Needs macOS (qlmanage, sips, iconutil)
 * and ImageMagick (`magick`) for the .ico. The generated files are committed, so building the
 * app does not need these tools.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(appDir, "packaging", "app-icon.svg");
const buildDir = join(appDir, "build");

if (process.platform !== "darwin") {
  console.error("[icons] Run this on macOS: it uses qlmanage, sips, and iconutil.");
  process.exit(1);
}

/** Apple's app icon grid: body size and offset on the 1024 px canvas. */
const MAC_BODY = 824;
const MAC_OFFSET = (1024 - MAC_BODY) / 2;
/** Where the body of app-icon.svg sits on its 1024 px canvas (its rounded <rect>). */
const SVG_BODY = { x: 64, size: 896 };

/** Continuous-corner outline (superellipse, n = 5), close to the macOS icon shape. */
function squirclePolygon(size, n = 5, steps = 720) {
  const half = size / 2;
  const points = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const x = half + half * Math.sign(c) * Math.abs(c) ** (2 / n);
    const y = half + half * Math.sign(s) * Math.abs(s) ** (2 / n);
    points.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return points.join(" ");
}

const run = (command, args) =>
  execFileSync(command, args, { stdio: ["ignore", "ignore", "inherit"] });
const work = mkdtempSync(join(tmpdir(), "cfdrop-icons-"));

try {
  // Quick Look renders the SVG with WebKit, so gradients and masks match a browser.
  run("qlmanage", ["-t", "-s", "1024", "-o", work, source]);
  const master = join(work, "master.png");
  renameSync(join(work, "app-icon.svg.png"), master);

  // macOS: cut the body out of the artwork, scale it to the grid, and give it the squircle.
  const body = join(work, "body.png");
  const mask = join(work, "mask.png");
  const macMaster = join(work, "mac-master.png");
  const crop = `${SVG_BODY.size}x${SVG_BODY.size}+${SVG_BODY.x}+${SVG_BODY.x}`;
  // The squircle reaches slightly further into the corners than the SVG's rounded rect, so
  // fill those few pixels with the background tone first.
  run("magick", [
    master,
    "-crop",
    crop,
    "+repage",
    "-background",
    "#121826",
    "-flatten",
    "-resize",
    `${MAC_BODY}x${MAC_BODY}`,
    body,
  ]);
  run("magick", [
    "-size",
    `${MAC_BODY}x${MAC_BODY}`,
    "xc:black",
    "-fill",
    "white",
    "-draw",
    `polygon ${squirclePolygon(MAC_BODY)}`,
    mask,
  ]);
  run("magick", [body, mask, "-alpha", "off", "-compose", "CopyOpacity", "-composite", body]);
  run("magick", [
    "-size",
    "1024x1024",
    "xc:none",
    body,
    "-geometry",
    `+${MAC_OFFSET}+${MAC_OFFSET}`,
    "-compose",
    "Over",
    "-composite",
    macMaster,
  ]);

  const iconset = join(work, "icon.iconset");
  run("mkdir", [iconset]);
  for (const size of [16, 32, 128, 256, 512]) {
    run("sips", [
      "-z",
      `${size}`,
      `${size}`,
      macMaster,
      "--out",
      join(iconset, `icon_${size}x${size}.png`),
    ]);
    const retina = `${size * 2}`;
    run("sips", [
      "-z",
      retina,
      retina,
      macMaster,
      "--out",
      join(iconset, `icon_${size}x${size}@2x.png`),
    ]);
  }
  run("iconutil", ["-c", "icns", iconset, "-o", join(buildDir, "icon.icns")]);
  run("sips", ["-z", "512", "512", master, "--out", join(buildDir, "icon.png")]);
  run("magick", [
    master,
    "-define",
    "icon:auto-resize=256,128,64,48,32,24,16",
    join(buildDir, "icon.ico"),
  ]);
  console.log("[icons] Wrote build/icon.icns, build/icon.ico, build/icon.png");
} finally {
  rmSync(work, { recursive: true, force: true });
}

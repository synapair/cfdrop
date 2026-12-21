#!/usr/bin/env node
/**
 * Bundles the Electron main process and preload script with esbuild.
 *
 *   electron/main.ts    -> out/main/index.cjs     (includes src/core and src/shared)
 *   electron/preload.ts -> out/preload/index.cjs
 *
 * The renderer is built separately by Vite (`vite build` -> out/renderer).
 * Pass --watch to rebuild on change (used by `npm run dev`).
 */

import { context } from "esbuild";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** @param {{ watch?: boolean, onRebuild?: () => void }} [options] */
export async function buildElectron({ watch = false, onRebuild } = {}) {
  const ctx = await context({
    absWorkingDir: APP_ROOT,
    entryPoints: {
      "main/index": "electron/main.ts",
      "preload/index": "electron/preload.ts",
    },
    outdir: "out",
    outExtension: { ".js": ".cjs" },
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
    sourcemap: "linked",
    logLevel: "info",
    plugins: onRebuild
      ? [{ name: "on-rebuild", setup: (build) => build.onEnd((result) => result.errors.length === 0 && onRebuild()) }]
      : [],
  });

  if (watch) {
    await ctx.watch();
    return ctx;
  }
  await ctx.rebuild();
  await ctx.dispose();
  return null;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  buildElectron({ watch: process.argv.includes("--watch") }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

#!/usr/bin/env node
/**
 * Development mode: starts the Vite dev server for the renderer (hot reload), bundles the main
 * process and preload in watch mode, and restarts Electron whenever they change.
 */

import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import electronPath from "electron";
import { createServer } from "vite";
import { buildElectron } from "./build-electron.mjs";

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const vite = await createServer({ root: APP_ROOT, configFile: resolve(APP_ROOT, "vite.config.ts") });
await vite.listen();
const devServerUrl = vite.resolvedUrls?.local[0];
if (!devServerUrl) throw new Error("Vite dev server did not report a URL.");
console.log(`Renderer dev server: ${devServerUrl}`);

/** @type {import("node:child_process").ChildProcess | null} */
let electron = null;
let restarting = false;

function startElectron() {
  electron = spawn(String(electronPath), [".", ...process.argv.slice(2)], {
    cwd: APP_ROOT,
    stdio: "inherit",
    env: { ...process.env, VITE_DEV_SERVER_URL: devServerUrl },
  });
  electron.on("exit", () => {
    if (!restarting) {
      void vite.close();
      process.exit(0);
    }
  });
}

function restartElectron() {
  if (!electron) {
    startElectron();
    return;
  }
  restarting = true;
  electron.once("exit", () => {
    restarting = false;
    startElectron();
  });
  electron.kill();
}

await buildElectron({ watch: true, onRebuild: restartElectron });

/**
 * Example: Using the cf-drop Core SDK programmatically (e.g. from Electron, Tauri, or a Node backend).
 *
 * Run with:
 *   CF_ACCOUNT_ID=... CF_API_TOKEN=... node examples/sdk-usage.ts
 */

import { loadConfig, uploadFile } from "../src/core/index.ts";

async function main() {
  const config = await loadConfig({
    overrides: {
      workerName: "cf-drop-gateway",
    },
  });

  const payload = new TextEncoder().encode("# Hello from cf-drop SDK!\n");

  const result = await uploadFile(config, {
    fileName: "hello.md",
    content: payload,
    cache: "1d",
    expires: "7d",
    password: "optional-passphrase",
    track: true,
    onProgress: (ev) => {
      console.log(`[${ev.step}] ${ev.message}`);
    },
  });

  console.log("Public URL:", result.publicUrl);
  console.log("Effective Cache-Control:", result.effectiveCacheControl);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

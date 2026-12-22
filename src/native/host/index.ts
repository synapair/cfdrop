/**
 * Entry point of `cfdrop-host` (see `protocol.ts`). In development the native apps run this file
 * with Node.js; packaged apps ship it as a standalone executable built by
 * `src/native/scripts/build-host.mjs`.
 */

import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { getGlobalConfigPath } from "../../core/config.ts";
import { CfDropCoreService } from "../../core/service.ts";
import { isSafeWebUrl } from "../../shared/validation.ts";
import { NativeHost } from "./host.ts";
import type { HostEmit, HostResponse } from "./protocol.ts";

// stdout carries the protocol only; anything the core logs goes to stderr.
console.log = console.info = console.debug = console.error;

const write = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);
const emit: HostEmit = (event, data) => void write({ event, data });

const host = new NativeHost({
  service: new CfDropCoreService({
    openExternalUrl: (url) => {
      if (isSafeWebUrl(url)) emit("openUrl", { url });
    },
  }),
  emit,
  stateDir: join(dirname(getGlobalConfigPath(process.env)), "app"),
  homeDir: homedir(),
});

async function handle(line: string): Promise<void> {
  let request: { id?: unknown; method?: unknown; params?: unknown };
  try {
    request = JSON.parse(line) as typeof request;
  } catch {
    console.error("Ignored a line that is not JSON.");
    return;
  }
  if (typeof request?.id !== "number") return;
  let response: HostResponse;
  try {
    const data = await host.call(request.method, request.params);
    response = { id: request.id, ok: true, data: data ?? null };
  } catch (err) {
    response = {
      id: request.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  write(response);
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on("line", (line) => void handle(line));
// The app quit (or crashed): stop with it.
lines.on("close", () => process.exit(0));

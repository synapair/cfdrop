#!/usr/bin/env node
/**
 * cfdrop CLI entrypoint.
 *
 * Dual-mode, multi-language design (default: English `en`, plus `ja`, `zh`, `ko`, `es`, `fr`, `de`):
 * - Interactive TUI mode: Run `cfdrop` with no arguments (or `cfdrop setup`) in a TTY
 *   to configure language, Cloudflare credentials/resources, upload files via wizard,
 *   browse/manage uploaded files, view country bar-chart stats, and deploy the Gateway Worker.
 * - Direct command mode: Pass subcommands & flags (`cfdrop upload ...`, `--lang ja`, `--json`, etc.)
 *   for fast scripting, CI pipelines, and power-user workflows.
 */

import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  APP_DISPLAY_NAME,
  APP_NAME,
  CloudflareApiError,
  DEFAULTS,
  SUPPORTED_LOCALES,
  getR2DashboardUrl,
  isR2NotEnabledError,
  loadConfig,
  normalizeLocale,
} from "../core/index.ts";
import type { CloudflareClient, Locale, StorageMode } from "../core/index.ts";
import { copyToClipboard } from "./clipboard.ts";
import { handleLogin, handleLogout, handleWhoami } from "./commands/auth.ts";
import { handleConfig, handleSetupOrSettings } from "./commands/config.ts";
import type { CliCommandContext, CliFlags } from "./commands/context.ts";
import { handleDeploy } from "./commands/deploy.ts";
import { handleDelete, handleList, handleStats, handleUpload } from "./commands/files.ts";
import { createTranslator } from "./i18n/index.ts";
import type { Translator } from "./i18n/index.ts";
import { runInteractiveApp } from "./interactive/index.ts";
import { isInteractiveTerminal, renderBanner, style } from "./ui.ts";

function buildHelpText(t: Translator): string {
  const banner = renderBanner(
    DEFAULTS.GATEWAY_VERSION,
    style.gray(t("banner.helpHint")),
    t("banner.tagline"),
    t("banner.title"),
  );
  const locales = SUPPORTED_LOCALES.join(", ");
  return `${banner}
${style.bold(t("help.usageHeader"))}
  ${style.brand("cfdrop")}                              ${t("help.cmdInteractive")}
  ${style.brand("cfdrop login")} [--remote]             ${t("help.cmdLogin")}
  ${style.brand("cfdrop logout")}                       ${t("help.cmdLogout")}
  ${style.brand("cfdrop whoami")}                       ${t("help.cmdWhoami")}
  ${style.brand("cfdrop setup")}                        ${t("help.cmdSetup")}
  ${style.brand("cfdrop upload")} <file> [options]      ${t("help.cmdUpload")}
  ${style.brand("cfdrop")} <file> [options]             ${t("help.cmdShorthand")}
  ${style.brand("cfdrop deploy")} [options]             ${t("help.cmdDeploy")}
  ${style.brand("cfdrop list")} [options]               ${t("help.cmdList")}
  ${style.brand("cfdrop stats")} <slug> [options]       ${t("help.cmdStats")}
  ${style.brand("cfdrop delete")} <slug> [options]      ${t("help.cmdDelete")}
  ${style.brand("cfdrop config")} [show|init] [options] ${t("help.cmdConfig")}

${style.bold(t("help.uploadOptsHeader"))}
  --worker <name>          ${t("help.optWorker", { default: DEFAULTS.WORKER_NAME })}
  --slug <path>            ${t("help.optSlug")}
  --cache <preset|sec>     ${t("help.optCache")}
  --expires <dur|ISO>      ${t("help.optExpires")}
  --password <password>    ${t("help.optPassword")}
  --track                  ${t("help.optTrack")}
  --content-type <mime>    ${t("help.optContentType")}
  --storage <auto|r2|kv>   ${t("help.optStorage")}
  --deploy                 ${t("help.optDeploy")}
  --no-copy                ${t("help.optNoCopy")}

${style.bold(t("help.generalOptsHeader"))}
  --lang <code>            ${t("help.optLang", { locales })}
  --remote                 ${t("help.optRemote")}
  --client-id <id>         ${t("help.optClientId")}
  --no-browser             ${t("help.optNoBrowser")}
  --rotate-secret          ${t("help.optRotate")}
  --emit-worker <path>     ${t("help.optEmit")}
  --global                 ${t("help.optGlobal")}
  --json                   ${t("help.optJson")}
  -h, --help               ${t("help.optHelp")}
  -v, --version            ${t("help.optVersion")}
`;
}

export interface CliRuntimeDeps {
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
  copyClipboard?: (text: string) => Promise<boolean>;
  client?: CloudflareClient;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  globalConfigPath?: string;
  oauthTokenPath?: string;
  /** Override TTY detection in automated tests. */
  isTTY?: boolean;
}

const PARSE_OPTIONS = {
  worker: { type: "string" },
  slug: { type: "string" },
  cache: { type: "string" },
  expires: { type: "string" },
  password: { type: "string" },
  "content-type": { type: "string" },
  storage: { type: "string" },
  "emit-worker": { type: "string" },
  "client-id": { type: "string" },
  lang: { type: "string" },
  remote: { type: "boolean", default: false },
  // The former name of --remote.
  device: { type: "boolean", default: false },
  "no-browser": { type: "boolean", default: false },
  track: { type: "boolean", default: false },
  deploy: { type: "boolean", default: false },
  "rotate-secret": { type: "boolean", default: false },
  "no-copy": { type: "boolean", default: false },
  json: { type: "boolean", default: false },
  global: { type: "boolean", default: false },
  help: { type: "boolean", short: "h", default: false },
  version: { type: "boolean", short: "v", default: false },
} as const;

type CommandHandler = (ctx: CliCommandContext) => number | Promise<number>;

const COMMANDS: Record<string, CommandHandler> = {
  login: handleLogin,
  logout: handleLogout,
  whoami: handleWhoami,
  setup: (ctx) => handleSetupOrSettings(ctx, "setup"),
  settings: (ctx) => handleSetupOrSettings(ctx, "settings"),
  config: handleConfig,
  deploy: handleDeploy,
  upload: handleUpload,
  list: handleList,
  stats: handleStats,
  delete: handleDelete,
};

export async function runCli(
  argv: string[],
  deps: CliRuntimeDeps = {},
): Promise<number> {
  const out = deps.stdout ?? ((msg: string) => console.log(msg));
  const errOut = deps.stderr ?? ((msg: string) => console.error(msg));
  const clipboardFn = deps.copyClipboard ?? copyToClipboard;
  const interactive = deps.isTTY ?? isInteractiveTerminal();

  let values: CliFlags;
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: PARSE_OPTIONS,
    });
    values = parsed.values as CliFlags;
    positionals = parsed.positionals;
  } catch (error: unknown) {
    const fallbackT = createTranslator(deps.env?.CFDROP_LANG || deps.env?.CF_DROP_LANG);
    errOut(
      fallbackT("cli.argError", {
        msg: error instanceof Error ? error.message : String(error),
      }),
    );
    errOut(fallbackT("cli.runHelp"));
    return 1;
  }

  const langOverride: Locale | undefined = values.lang
    ? normalizeLocale(values.lang)
    : undefined;
  const storageOverride: StorageMode | undefined =
    values.storage === "auto" || values.storage === "r2" || values.storage === "kv"
      ? values.storage
      : undefined;

  const config = await loadConfig({
    cwd: deps.cwd,
    env: deps.env,
    globalConfigPath: deps.globalConfigPath,
    oauthTokenPath: deps.oauthTokenPath,
    overrides: {
      ...(values.worker ? { workerName: values.worker } : {}),
      ...(langOverride ? { language: langOverride } : {}),
      ...(storageOverride ? { storageMode: storageOverride } : {}),
      ...(values["client-id"] ? { oauth: { clientId: values["client-id"] } } : {}),
    },
  });

  const t = createTranslator(config.language);

  if (values.version) {
    out(`${APP_DISPLAY_NAME} (${APP_NAME}) v${DEFAULTS.GATEWAY_VERSION}`);
    return 0;
  }

  if (values.help) {
    out(buildHelpText(t));
    return 0;
  }

  const interactiveCtx = {
    cwd: deps.cwd,
    env: deps.env,
    globalConfigPath: deps.globalConfigPath,
    client: deps.client,
    copyClipboard: clipboardFn,
    initialLanguage: langOverride,
  };

  if (positionals.length === 0) {
    if (interactive && !values.json) {
      return runInteractiveApp(interactiveCtx);
    }
    out(buildHelpText(t));
    return 0;
  }

  const firstPositional = positionals[0]!;
  const isKnownCommand = Object.hasOwn(COMMANDS, firstPositional);
  const command = isKnownCommand ? firstPositional : "upload";
  const args = isKnownCommand ? positionals.slice(1) : positionals;
  const handler = COMMANDS[command];

  if (!handler) {
    errOut(t("cli.unknownCmd", { cmd: command }));
    return 1;
  }

  const ctx: CliCommandContext = {
    config,
    t,
    values,
    args,
    interactive,
    interactiveCtx,
    out,
    errOut,
    clipboardFn,
    client: deps.client,
    cwd: deps.cwd,
    env: deps.env,
    globalConfigPath: deps.globalConfigPath,
  };

  try {
    return await handler(ctx);
  } catch (error: unknown) {
    if (error instanceof CloudflareApiError) {
      errOut(`${t("common.cfApiError")} (${error.status}): ${error.message}`);
      if (isR2NotEnabledError(error)) {
        const url = config.accountId
          ? getR2DashboardUrl(config.accountId)
          : "https://dash.cloudflare.com/";
        errOut(t("common.r2NotEnabledHint", { url }));
      } else if (error.status === 401 || error.status === 403) {
        errOut(t("common.permissionHint"));
      }
      return 1;
    }
    const { code, path } = error as NodeJS.ErrnoException;
    if (command === "upload" && code === "ENOENT" && path !== undefined) {
      errOut(`${t("common.errorTitle")}: ${t("upload.fileNotFound", { path })}`);
      errOut(t("cli.runHelp"));
      return 1;
    }
    errOut(`${t("common.errorTitle")}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

let mainInvoked = false;

/**
 * Invoke the CLI once as the process entrypoint (safe for both Node.js and single-file binaries).
 */
export function runCliAsMain(): void {
  if (mainInvoked) return;
  mainInvoked = true;
  runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}

// Run when invoked directly as a script (including via npm/npx/Homebrew symlinks)
function isDirectCliExecution(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  }
}

if (isDirectCliExecution()) {
  runCliAsMain();
}

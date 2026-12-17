#!/usr/bin/env node
/**
 * cfdrop CLI entrypoint.
 *
 * Dual-mode, multi-language design (default: English `en`, plus `ja`, `zh`, `ko`, `es`, `fr`, `de`):
 * - Interactive TUI mode: Run `cfdrop` with no arguments (or `cfdrop setup`) in a TTY
 *   to configure language, Cloudflare credentials/resources after launch, upload files via wizard,
 *   browse/manage uploaded files, view country bar-chart stats, and deploy the Gateway Worker.
 * - Direct command mode: Pass subcommands & flags (`cfdrop upload ...`, `--lang ja`, `--json`, etc.)
 *   for fast scripting, CI pipelines, and power-user workflows.
 */

import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  CloudflareApiError,
  DEFAULTS,
  SUPPORTED_LOCALES,
  deleteFile,
  deployGateway,
  generateGatewayWorker,
  getFileStats,
  getGlobalConfigPath,
  getR2DashboardUrl,
  isR2NotEnabledError,
  listFiles,
  loadConfig,
  logoutOAuth,
  normalizeLocale,
  saveConfigFile,
  uploadFileFromPath,
} from "../core/index.ts";
import type { CloudflareClient, Locale, ProgressEvent, StorageMode } from "../core/index.ts";
import { copyToClipboard } from "./clipboard.ts";
import { createTranslator } from "./i18n/index.ts";
import type { Translator } from "./i18n/index.ts";
import {
  runGuidedSetupWizard,
  runInteractiveApp,
  runOAuthLoginFlow,
  runSettingsMenu,
} from "./interactive.ts";
import {
  PromptCancelledError,
  Spinner,
  formatBytes,
  isInteractiveTerminal,
  maskSecret,
  renderBanner,
  renderBarChart,
  renderBox,
  renderKeyValue,
  style,
} from "./ui.ts";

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
  ${style.brand("cfdrop login")} [--device]             ${t("help.cmdLogin")}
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
  --device                 ${t("help.optDevice")}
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

export async function runCli(
  argv: string[],
  deps: CliRuntimeDeps = {},
): Promise<number> {
  const out = deps.stdout ?? ((msg: string) => console.log(msg));
  const errOut = deps.stderr ?? ((msg: string) => console.error(msg));
  const clipboardFn = deps.copyClipboard ?? copyToClipboard;
  const interactive = deps.isTTY ?? isInteractiveTerminal();

  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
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
      },
    });
  } catch (error: unknown) {
    const fallbackT = createTranslator(deps.env?.CF_DROP_LANG);
    errOut(
      fallbackT("cli.argError", {
        msg: error instanceof Error ? error.message : String(error),
      }),
    );
    errOut(fallbackT("cli.runHelp"));
    return 1;
  }

  const { values, positionals } = parsed;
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
    out(`cfdrop v${DEFAULTS.GATEWAY_VERSION}`);
    return 0;
  }

  if (values.help) {
    out(buildHelpText(t));
    return 0;
  }

  // No arguments: launch rich interactive app in TTY, or show help in non-TTY
  if (positionals.length === 0) {
    if (interactive && !values.json) {
      return runInteractiveApp({
        cwd: deps.cwd,
        env: deps.env,
        globalConfigPath: deps.globalConfigPath,
        client: deps.client,
        copyClipboard: clipboardFn,
        initialLanguage: langOverride,
      });
    }
    out(buildHelpText(t));
    return 0;
  }

  const knownSubcommands = new Set([
    "upload",
    "deploy",
    "list",
    "stats",
    "delete",
    "config",
    "setup",
    "settings",
    "login",
    "logout",
    "whoami",
  ]);
  const firstPositional = positionals[0]!;
  const command = knownSubcommands.has(firstPositional) ? firstPositional : "upload";
  const commandArgs = knownSubcommands.has(firstPositional)
    ? positionals.slice(1)
    : positionals;

  const interactiveCtx = {
    cwd: deps.cwd,
    env: deps.env,
    globalConfigPath: deps.globalConfigPath,
    client: deps.client,
    copyClipboard: clipboardFn,
    initialLanguage: langOverride,
  };

  try {
    // -----------------------------------------------------------------------
    // login / logout / whoami (Cloudflare OAuth 2.0)
    // -----------------------------------------------------------------------
    if (command === "login") {
      try {
        const updated = await runOAuthLoginFlow(config, interactiveCtx, {
          flow: values.device ? "device" : interactive ? undefined : "browser",
          clientId: values["client-id"],
          noBrowser: values["no-browser"],
          autoSaveConfig: true,
        });
        if (values.json) {
          out(
            JSON.stringify(
              {
                ok: true,
                authMode: updated.authMode,
                accountId: updated.accountId,
                userEmail: updated.oauthTokens?.userEmail,
                expiresAt: updated.oauthTokens?.expiresAt,
              },
              null,
              2,
            ),
          );
        }
        return 0;
      } catch (err) {
        if (err instanceof PromptCancelledError) {
          out(style.gray(t("common.cancelled")));
          return 0;
        }
        throw err;
      }
    }

    if (command === "logout") {
      const res = await logoutOAuth({
        tokenPath: config.oauthTokenPath,
        clientSecret: config.oauth.clientSecret,
      });
      if (values.json) {
        out(JSON.stringify(res, null, 2));
      } else if (res.removedLocalFile) {
        out(`  ${style.green("✔")} ${t("oauth.loggedOut")}`);
      } else {
        out(`  ${style.gray(t("oauth.notLoggedIn"))}`);
      }
      return 0;
    }

    if (command === "whoami") {
      const summary = {
        authMode: config.authMode,
        accountId: config.accountId || null,
        userEmail: config.oauthTokens?.userEmail ?? null,
        expiresAt: config.oauthTokens?.expiresAt ?? null,
        hasRefreshToken: Boolean(config.oauthTokens?.refreshToken),
        workerName: config.workerName,
      };
      if (values.json) {
        out(JSON.stringify(summary, null, 2));
      } else {
        const modeText =
          config.authMode === "oauth"
            ? style.green(t("oauth.modeOAuth"))
            : config.authMode === "api-token"
              ? style.cyan(t("oauth.modeApiToken"))
              : style.yellow(t("oauth.modeNone"));
        const rows: Array<[string, string]> = [
          [t("oauth.labelAuthMode"), modeText],
          [t("settings.labelAccount"), config.accountId || style.yellow(t("common.notSet"))],
        ];
        if (config.oauthTokens?.userEmail) {
          rows.push([t("oauth.labelUser"), config.oauthTokens.userEmail]);
        }
        if (config.authMode === "oauth") {
          rows.push([
            t("oauth.labelExpires"),
            config.oauthTokens?.expiresAt ?? style.gray(t("upload.expiresNever")),
          ]);
          rows.push([
            t("oauth.labelRefresh"),
            config.oauthTokens?.refreshToken
              ? style.green(t("common.on"))
              : style.gray(t("common.off")),
          ]);
        }
        rows.push([t("settings.labelWorker"), config.workerName]);
        out(renderBox(t("oauth.whoamiTitle"), renderKeyValue(rows), { accent: "brand" }));
      }
      return 0;
    }

    // -----------------------------------------------------------------------
    // setup / settings (interactive post-launch setup wizard)
    // -----------------------------------------------------------------------
    if (command === "setup" || command === "settings") {
      if (!interactive) {
        errOut(t("cli.setupNeedTty"));
        return 1;
      }
      try {
        if (command === "setup") {
          await runGuidedSetupWizard(config, interactiveCtx);
        } else {
          await runSettingsMenu(config, interactiveCtx);
        }
        return 0;
      } catch (err) {
        if (err instanceof PromptCancelledError) {
          out(style.gray(t("common.cancelled")));
          return 0;
        }
        throw err;
      }
    }

    // -----------------------------------------------------------------------
    // config
    // -----------------------------------------------------------------------
    if (command === "config") {
      if (commandArgs[0] === "init") {
        const targetPath = values.global
          ? (deps.globalConfigPath ?? getGlobalConfigPath(deps.env))
          : `${deps.cwd ?? process.cwd()}/.cfdroprc.json`;
        await saveConfigFile(targetPath, {
          accountId: config.accountId || "YOUR_CLOUDFLARE_ACCOUNT_ID",
          apiToken: config.apiToken || "YOUR_CLOUDFLARE_API_TOKEN",
          workerName: config.workerName,
          r2BucketName: config.r2BucketName,
          kvNamespaceTitle: config.kvNamespaceTitle,
          defaultCache: config.defaultCache,
          defaultTrack: config.defaultTrack,
          language: config.language,
        });
        out(t("cli.createdConfig", { path: targetPath }));
        return 0;
      }

      // If interactive TTY and no `show` / `--json`, open the interactive settings editor
      if (interactive && !values.json && commandArgs[0] !== "show") {
        try {
          await runSettingsMenu(config, interactiveCtx);
          return 0;
        } catch (err) {
          if (err instanceof PromptCancelledError) return 0;
          throw err;
        }
      }

      const display = {
        language: config.language,
        accountId: config.accountId || t("common.notSet"),
        apiToken: maskSecret(config.apiToken, t("common.notSet")),
        workerName: config.workerName,
        r2BucketName: config.r2BucketName,
        kvNamespaceId: config.kvNamespaceId ?? t("settings.kvAutoResolve"),
        kvNamespaceTitle: config.kvNamespaceTitle,
        defaultCache: config.defaultCache,
        defaultTrack: config.defaultTrack,
        customDomain: config.customDomain ?? t("settings.domainDefault"),
        loadedSources: config.loadedSources,
      };
      if (values.json || !interactive) {
        out(JSON.stringify(display, null, 2));
      } else {
        out(
          renderBox(
            t("settings.boxTitle"),
            renderKeyValue([
              [t("settings.labelLang"), display.language],
              [t("settings.labelAccount"), display.accountId],
              [t("settings.labelToken"), display.apiToken],
              [t("settings.labelWorker"), display.workerName],
              [t("settings.labelR2"), display.r2BucketName],
              [t("settings.labelKv"), display.kvNamespaceTitle],
              [t("settings.labelCache"), display.defaultCache],
              [t("settings.labelTrack"), display.defaultTrack ? t("common.on") : t("common.off")],
              [t("settings.labelDomain"), display.customDomain],
              [
                t("settings.labelLoadedConfigs"),
                display.loadedSources.length > 0
                  ? display.loadedSources.join(", ")
                  : t("common.none"),
              ],
            ]),
            { accent: "brand" },
          ),
        );
      }
      return 0;
    }

    // -----------------------------------------------------------------------
    // deploy
    // -----------------------------------------------------------------------
    if (command === "deploy") {
      if (values["emit-worker"]) {
        const bundle = await generateGatewayWorker({
          kvNamespaceId: config.kvNamespaceId ?? "REPLACE_WITH_KV_NAMESPACE_ID",
          r2BucketName: config.r2BucketName,
          siteTitle: config.siteTitle,
          defaultLanguage: config.language,
          compatibilityDate: config.compatibilityDate,
        });
        await writeFile(values["emit-worker"], bundle.jsModule, "utf8");
        out(t("gateway.emitted", { path: values["emit-worker"] }));
        return 0;
      }

      const spinner =
        !values.json && interactive ? new Spinner(t("gateway.deploying")).start() : null;
      const onProgress = (event: ProgressEvent) => {
        if (spinner) {
          spinner.update(event.message);
        } else if (!values.json) {
          errOut(`  -> [${event.step}] ${event.message}`);
        }
      };

      try {
        const result = await deployGateway({
          config,
          client: deps.client,
          rotateAuthSecret: values["rotate-secret"],
          onProgress,
        });
        spinner?.succeed(t("gateway.deploySuccess"));

        if (values.json) {
          out(JSON.stringify(result, null, 2));
        } else {
          out("");
          out(
            renderBox(
              t("gateway.deployTitle"),
              renderKeyValue([
                [t("settings.labelWorker"), result.workerName],
                [t("gateway.labelUrl"), style.cyan(result.workerBaseUrl)],
                [t("gateway.labelKv"), `${result.kvNamespaceTitle} (${result.kvNamespaceId})`],
                [
                  t("upload.labelStorage"),
                  result.storageBackend === "r2"
                    ? `${t("upload.storageR2")} (${result.r2BucketName})`
                    : result.r2FallbackUsed
                      ? style.yellow(t("upload.storageKvFallback"))
                      : t("upload.storageKv"),
                ],
              ]),
              { accent: "green" },
            ),
          );
        }
        return 0;
      } catch (err) {
        spinner?.fail(t("gateway.deployFailed"));
        throw err;
      }
    }

    // -----------------------------------------------------------------------
    // upload
    // -----------------------------------------------------------------------
    if (command === "upload") {
      const filePath = commandArgs[0];
      if (!filePath) {
        errOut(t("cli.needFile"));
        return 1;
      }

      const spinner =
        !values.json && interactive ? new Spinner(t("upload.preparing")).start() : null;
      const onProgress = (event: ProgressEvent) => {
        if (spinner) {
          spinner.update(event.message);
        } else if (!values.json) {
          errOut(`  -> [${event.step}] ${event.message}`);
        }
      };

      try {
        const result = await uploadFileFromPath(
          config,
          filePath,
          {
            slug: values.slug,
            cache: values.cache,
            expires: values.expires,
            password: values.password,
            track: values.track ? true : undefined,
            contentType: values["content-type"],
            forceDeploy: values.deploy,
            onProgress,
          },
          deps.client,
        );
        spinner?.succeed(t("upload.doneSpinner"));

        let copied = false;
        if (!values["no-copy"]) {
          copied = await clipboardFn(result.publicUrl);
        }

        if (values.json) {
          out(JSON.stringify({ ...result, copiedToClipboard: copied }, null, 2));
        } else {
          const storageText =
            result.storageBackend === "r2"
              ? t("upload.storageR2")
              : result.r2FallbackUsed
                ? style.yellow(t("upload.storageKvFallback"))
                : t("upload.storageKv");
          const rows: Array<[string, string]> = [
            [
              t("upload.labelPublicUrl"),
              `${style.bold(style.cyan(result.publicUrl))}${
                copied ? `  ${style.badgeGreen(t("common.copiedBadge"))}` : ""
              }`,
            ],
            [
              t("upload.labelFile"),
              `${result.metadata.fileName} (${formatBytes(result.metadata.size)}, ${result.metadata.contentType})`,
            ],
            [t("upload.labelStorage"), storageText],
            [t("upload.labelCache"), result.effectiveCacheControl],
          ];
          if (result.metadata.passwordHash) {
            rows.push([t("upload.labelPassword"), style.green(t("upload.passwordAuthCookie"))]);
          }
          if (result.metadata.expiresAt) {
            rows.push([t("upload.labelExpires"), result.metadata.expiresAt]);
          }
          rows.push([
            t("upload.labelTracker"),
            result.metadata.trackingEnabled ? style.green(t("common.on")) : t("common.off"),
          ]);
          out("");
          out(renderBox(t("upload.doneTitle"), renderKeyValue(rows), { accent: "green" }));
        }
        return 0;
      } catch (err) {
        spinner?.fail(t("upload.failed"));
        throw err;
      }
    }

    // -----------------------------------------------------------------------
    // list
    // -----------------------------------------------------------------------
    if (command === "list") {
      const files = await listFiles(config, deps.client);
      if (values.json) {
        out(JSON.stringify(files, null, 2));
        return 0;
      }
      if (files.length === 0) {
        out(t("files.empty"));
        return 0;
      }
      const lines = files.map((file) => {
        const flags = [
          file.passwordHash ? style.yellow(`🔒 ${t("files.badgeLocked")}`) : null,
          file.trackingEnabled ? style.cyan(`📊 ${t("files.badgeTracked")}`) : null,
          file.expiresAt ? style.gray(`⏳ ${file.expiresAt}`) : null,
        ]
          .filter(Boolean)
          .join("  ");
        return `${style.bold(file.slug)}  ${style.gray("·")}  ${file.fileName} (${formatBytes(
          file.size,
        )})  ${style.gray(file.cacheControl)}${flags ? `  ${flags}` : ""}`;
      });
      out(renderBox(t("files.selectPrompt", { count: files.length }), lines, { accent: "brand" }));
      return 0;
    }

    // -----------------------------------------------------------------------
    // stats
    // -----------------------------------------------------------------------
    if (command === "stats") {
      const slug = commandArgs[0];
      if (!slug) {
        errOut(t("cli.needSlug", { cmd: "stats" }));
        return 1;
      }
      const stats = await getFileStats(config, slug, deps.client);
      if (values.json) {
        out(JSON.stringify(stats, null, 2));
        return 0;
      }
      if (!stats) {
        out(t("files.statsEmpty"));
        return 0;
      }
      const lines = [
        ...renderKeyValue([
          [t("files.statsViews"), style.bold(String(stats.totalViews))],
          [t("files.statsLast"), stats.lastAccessedAt],
        ]),
        "",
        style.bold(t("files.statsCountries")),
        ...renderBarChart(Object.entries(stats.countries), 22, t("common.noData")),
      ];
      if (stats.recent.length > 0) {
        lines.push("", style.bold(t("files.statsRecent")));
        for (const ev of stats.recent.slice(0, 10)) {
          lines.push(
            `  ${style.gray(ev.accessedAt)}  ${style.brand(
              `${ev.country}${ev.region ? `/${ev.region}` : ""}`,
            )}  ${style.gray(`UA: ${ev.userAgent ?? "-"}`)}`,
          );
        }
      }
      out(renderBox(t("files.statsTitleSlug", { slug: stats.slug }), lines, { accent: "cyan" }));
      return 0;
    }

    // -----------------------------------------------------------------------
    // delete
    // -----------------------------------------------------------------------
    if (command === "delete") {
      const slug = commandArgs[0];
      if (!slug) {
        errOut(t("cli.needSlug", { cmd: "delete" }));
        return 1;
      }
      const res = await deleteFile(config, slug, deps.client);
      if (values.json) {
        out(JSON.stringify(res, null, 2));
      } else if (res.deleted) {
        out(`  ${style.green("✔")} ${t("files.deleted", { slug: res.slug })}`);
      } else {
        out(`  ${style.yellow("!")} ${t("files.notFound", { slug: res.slug })}`);
      }
      return 0;
    }

    errOut(t("cli.unknownCmd", { cmd: command }));
    return 1;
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

// Run when invoked directly as a script
const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  runCliAsMain();
}

/**
 * Interactive TUI flows for cfdrop.
 *
 * Allows users to launch `cfdrop` directly with no flags and configure
 * language, Cloudflare credentials, resource names, defaults, uploads,
 * file management, and Gateway Worker deployments interactively.
 */

import { stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  CloudflareApiError,
  CloudflareClient,
  DEFAULTS,
  LOCALE_INFO,
  SUPPORTED_LOCALES,
  deleteFile,
  deployGateway,
  detectMimeType,
  generateGatewayWorker,
  getFileStats,
  getGlobalConfigPath,
  getR2DashboardUrl,
  isR2NotEnabledError,
  listFiles,
  loadConfig,
  loginWithBrowserPkce,
  loginWithDeviceFlow,
  logoutOAuth,
  normalizeSlug,
  parseCacheControl,
  parseExpiration,
  resolveValidAuthConfig,
  resolveWorkerBaseUrl,
  saveConfigFile,
  saveOAuthTokens,
  uploadFileFromPath,
} from "../core/index.ts";
import type {
  CfDropConfigFile,
  FileMetadata,
  Locale,
  OAuthTokenSet,
  ResolvedConfig,
} from "../core/index.ts";
import { openInBrowser } from "./browser.ts";
import { copyToClipboard } from "./clipboard.ts";
import { createTranslator } from "./i18n/index.ts";
import type { Translator } from "./i18n/index.ts";
import {
  PromptCancelledError,
  Spinner,
  cleanFilePathInput,
  confirmPrompt,
  formatBytes,
  maskSecret,
  passwordPrompt,
  pressAnyKey,
  renderBanner,
  renderBarChart,
  renderBox,
  renderKeyValue,
  selectPrompt,
  style,
  textPrompt,
} from "./ui.ts";

export interface InteractiveContext {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  globalConfigPath?: string;
  client?: CloudflareClient;
  copyClipboard?: (text: string) => Promise<boolean>;
  initialLanguage?: Locale;
}

function print(text: string = ""): void {
  process.stdout.write(`${text}\n`);
}

function hasCredentials(config: ResolvedConfig): boolean {
  return Boolean(config.accountId && config.apiToken);
}

function localeDisplayName(locale: Locale): string {
  const info = LOCALE_INFO[locale];
  return info.nativeName === info.englishName
    ? `${info.nativeName} (${info.code})`
    : `${info.nativeName} / ${info.englishName} (${info.code})`;
}

function buildStatusLine(config: ResolvedConfig, t: Translator): string {
  if (!hasCredentials(config)) {
    return `${style.badgeYellow(t("status.unconfiguredBadge"))}  ${style.gray(
      t("status.unconfiguredDesc"),
    )}`;
  }
  const sourceLabel =
    config.authMode === "oauth"
      ? config.oauthTokens?.userEmail
        ? `OAuth (${config.oauthTokens.userEmail})`
        : "OAuth"
      : config.loadedSources.length > 0
        ? basename(config.loadedSources[config.loadedSources.length - 1]!)
        : "env";
  return `${style.badgeGreen(t("status.readyBadge"))}  ${style.gray(
    t("status.readyDesc", {
      worker: config.workerName,
      bucket: config.r2BucketName,
      source: sourceLabel,
    }),
  )}`;
}

function formatErrorBox(error: unknown, t: Translator, accountId?: string): string {
  const lines: string[] = [];
  if (error instanceof CloudflareApiError) {
    lines.push(`${style.red(t("common.cfApiError"))} (HTTP ${error.status})`);
    lines.push(error.message);
    if (isR2NotEnabledError(error)) {
      const url = accountId
        ? getR2DashboardUrl(accountId)
        : "https://dash.cloudflare.com/";
      lines.push("");
      lines.push(style.yellow(t("common.r2NotEnabledHint", { url })));
    } else if (error.status === 401 || error.status === 403) {
      lines.push("");
      lines.push(style.yellow(t("common.permissionHint")));
    }
  } else {
    lines.push(error instanceof Error ? error.message : String(error));
  }
  return renderBox(t("common.errorTitle"), lines, { accent: "red" });
}

function toConfigFilePayload(config: ResolvedConfig): CfDropConfigFile {
  return {
    accountId: config.accountId || undefined,
    // Only persist static API token; OAuth access/refresh tokens live in `~/.config/cfdrop/oauth-tokens.json`.
    ...(config.authMode === "api-token" && config.apiToken ? { apiToken: config.apiToken } : {}),
    ...(config.oauth.clientId
      ? {
          oauth: {
            clientId: config.oauth.clientId,
            ...(config.oauth.clientSecret ? { clientSecret: config.oauth.clientSecret } : {}),
            redirectUri: config.oauth.redirectUri,
            issuerUrl: config.oauth.issuerUrl,
          },
        }
      : {}),
    workerName: config.workerName,
    r2BucketName: config.r2BucketName,
    ...(config.kvNamespaceId ? { kvNamespaceId: config.kvNamespaceId } : {}),
    kvNamespaceTitle: config.kvNamespaceTitle,
    defaultCache: config.defaultCache,
    defaultTrack: config.defaultTrack,
    ...(config.customDomain ? { customDomain: config.customDomain } : {}),
    siteTitle: config.siteTitle,
    language: config.language,
  };
}

// ---------------------------------------------------------------------------
// Live Language Picker
// ---------------------------------------------------------------------------

export async function promptLanguagePicker(
  currentLocale: Locale,
  t: Translator,
): Promise<Locale> {
  const initialIndex = Math.max(0, SUPPORTED_LOCALES.indexOf(currentLocale));
  return selectPrompt<Locale>({
    message: t("settings.langPrompt"),
    hint: t("common.navHint"),
    initialIndex,
    options: SUPPORTED_LOCALES.map((code) => {
      const info = LOCALE_INFO[code];
      return {
        value: code,
        label: info.nativeName,
        hint: info.englishName === info.nativeName ? code : `${info.englishName} (${code})`,
      };
    }),
  });
}

// ---------------------------------------------------------------------------
// Connection Verification Helper
// ---------------------------------------------------------------------------

async function runConnectionDiagnostics(
  config: ResolvedConfig,
  t: Translator,
  clientOverride?: CloudflareClient,
): Promise<boolean> {
  if (!hasCredentials(config)) {
    print(renderBox(t("conn.title"), [style.yellow(t("conn.needCreds"))], { accent: "red" }));
    return false;
  }

  const spinner = new Spinner(t("conn.checking")).start();
  try {
    const active = clientOverride ? config : await resolveValidAuthConfig(config);
    const client =
      clientOverride ??
      new CloudflareClient({
        accountId: active.accountId,
        apiToken: active.apiToken,
      });
    const check = await client.verifyConnection();
    if (check.ok) {
      spinner.succeed(t("conn.success"));
    } else {
      spinner.fail(t("conn.partialFail"));
    }

    const lines = [
      check.workers.ok
        ? `${style.green("✔")} Workers Scripts    ${style.gray(
            t("conn.workersSubdomain", { subdomain: check.workers.subdomain ?? "" }),
          )}`
        : `${style.red("✖")} Workers Scripts    ${style.red(
            check.workers.error ?? t("conn.missingPerm"),
          )}`,
      check.kv.ok
        ? `${style.green("✔")} Workers KV         ${style.gray(
            t("conn.kvCount", { count: check.kv.count ?? 0 }),
          )}`
        : `${style.red("✖")} Workers KV         ${style.red(
            check.kv.error ?? t("conn.missingPerm"),
          )}`,
      check.r2.ok
        ? `${style.green("✔")} Cloudflare R2      ${style.gray(
            t("conn.r2Count", { count: check.r2.count ?? 0 }),
          )}`
        : check.r2.notEnabled
          ? `${style.yellow("⚠")} Cloudflare R2      ${style.yellow(
              t("conn.r2NotEnabledFallback", {
                url: check.r2.dashboardUrl ?? getR2DashboardUrl(config.accountId),
              }),
            )}`
          : `${style.red("✖")} Cloudflare R2      ${style.red(
              check.r2.error ?? t("conn.missingPerm"),
            )}`,
    ];
    print("");
    print(renderBox(t("conn.title"), lines, { accent: check.ok ? "green" : "red" }));
    return check.ok;
  } catch (err: unknown) {
    spinner.fail(t("conn.failed"));
    print(formatErrorBox(err, t, config.accountId));
    return false;
  }
}

// ---------------------------------------------------------------------------
// Cloudflare OAuth 2.0 Login Flow (Browser PKCE + Device Code + Account Discovery)
// ---------------------------------------------------------------------------

export interface RunOAuthLoginOptions {
  /** Force flow type ("browser" or "device"). Prompts interactively if omitted. */
  flow?: "browser" | "device";
  /** Explicit OAuth clientId override. */
  clientId?: string;
  /** Skip auto-opening system browser in PKCE flow. */
  noBrowser?: boolean;
  /** Persist discovered accountId & clientId to global config automatically (used by `cfdrop login`). */
  autoSaveConfig?: boolean;
}

export async function runOAuthLoginFlow(
  initialConfig: ResolvedConfig,
  ctx: InteractiveContext,
  options: RunOAuthLoginOptions = {},
): Promise<ResolvedConfig> {
  const config: ResolvedConfig = {
    ...initialConfig,
    oauth: { ...initialConfig.oauth },
  };
  const t = createTranslator(config.language);

  const flow: "browser" | "device" =
    options.flow ??
    (await selectPrompt<"browser" | "device">({
      message: t("oauth.methodPrompt"),
      hint: t("common.navHint"),
      options: [
        {
          value: "browser",
          label: t("oauth.methodBrowser"),
          hint: t("oauth.methodBrowserHint"),
        },
        {
          value: "device",
          label: t("oauth.methodDevice"),
          hint: t("oauth.methodDeviceHint"),
        },
      ],
    }));

  let clientId = options.clientId?.trim() || config.oauth.clientId?.trim() || "";
  if (!clientId) {
    print("");
    print(
      renderBox(
        t("oauth.guideTitle"),
        [
          t("oauth.guideBody1"),
          t("oauth.guideBody2"),
          ...(flow === "browser"
            ? ["", style.cyan(t("oauth.guideRedirect", { uri: config.oauth.redirectUri }))]
            : []),
        ],
        { accent: "cyan" },
      ),
    );
    print("");

    clientId = await textPrompt({
      message: t("oauth.clientIdPrompt"),
      placeholder: t("oauth.clientIdPlaceholder"),
      emptyLabel: t("common.empty"),
      validate: (v) => (v.trim() ? undefined : t("oauth.clientIdRequired")),
      transform: (v) => v.trim(),
    });
  }
  config.oauth.clientId = clientId;

  let tokens: OAuthTokenSet;
  if (flow === "browser") {
    const spinner = new Spinner(t("oauth.waitingCallback"));
    try {
      tokens = await loginWithBrowserPkce({
        clientId,
        clientSecret: config.oauth.clientSecret,
        redirectUri: config.oauth.redirectUri,
        scopes: config.oauth.scopes,
        issuerUrl: config.oauth.issuerUrl,
        onAuthUrl: async ({ authorizeUrl }) => {
          const opened = options.noBrowser ? false : await openInBrowser(authorizeUrl);
          if (opened) {
            print(`  ${style.cyan("↗")} ${t("oauth.openingBrowser")}`);
          } else {
            print(`  ${style.yellow("!")} ${t("oauth.openUrlManually")}`);
          }
          print(`  ${style.underline(style.cyan(authorizeUrl))}\n`);
          spinner.start();
        },
      });
      spinner.succeed(t("oauth.loginSuccess"));
    } catch (err) {
      spinner.fail(t("oauth.loginFailed"));
      throw err;
    }
  } else {
    const spinner = new Spinner(t("oauth.deviceWaiting"));
    try {
      tokens = await loginWithDeviceFlow({
        clientId,
        clientSecret: config.oauth.clientSecret,
        scopes: config.oauth.scopes,
        issuerUrl: config.oauth.issuerUrl,
        onDeviceCode: async (info) => {
          const clipboardFn = ctx.copyClipboard ?? copyToClipboard;
          const copied = await clipboardFn(info.userCode);
          const openUrl = info.verificationUriComplete ?? info.verificationUri;
          if (!options.noBrowser) {
            await openInBrowser(openUrl);
          }
          print("");
          print(
            renderBox(
              t("oauth.deviceBoxTitle"),
              [
                t("oauth.deviceStep1"),
                `  ${style.bold(style.cyan(info.verificationUri))}`,
                "",
                t("oauth.deviceStep2"),
                `  ${style.badgeBrand(info.userCode)}${
                  copied ? `  ${style.green(t("oauth.deviceCodeCopied"))}` : ""
                }`,
              ],
              { accent: "brand" },
            ),
          );
          print("");
          spinner.start();
        },
      });
      spinner.succeed(t("oauth.loginSuccess"));
    } catch (err) {
      spinner.fail(t("oauth.loginFailed"));
      throw err;
    }
  }

  // Persist OAuth token set securely (`chmod 0600`)
  await saveOAuthTokens(config.oauthTokenPath, tokens);
  config.oauthTokens = tokens;
  config.authMode = "oauth";
  config.apiToken = tokens.accessToken;

  // Auto-discover Cloudflare Account ID via `/accounts`
  const accSpinner = new Spinner(t("oauth.fetchingAccounts")).start();
  try {
    const accounts = await CloudflareClient.listAccountsWithToken(tokens.accessToken);
    accSpinner.stop();
    if (accounts.length === 1) {
      config.accountId = accounts[0]!.id;
      print(
        `  ${style.green("✔")} ${t("oauth.accountAutoSelected", {
          name: accounts[0]!.name,
          id: accounts[0]!.id,
        })}`,
      );
    } else if (accounts.length > 1) {
      config.accountId = await selectPrompt<string>({
        message: t("oauth.selectAccount"),
        hint: t("common.navHint"),
        options: accounts.map((acc) => ({
          value: acc.id,
          label: acc.name,
          hint: acc.id,
        })),
      });
    } else {
      print(`  ${style.yellow("!")} ${t("oauth.noAccountsFound")}`);
    }
  } catch {
    accSpinner.stop();
    print(`  ${style.yellow("!")} ${t("oauth.noAccountsFound")}`);
  }

  if (options.autoSaveConfig) {
    const targetPath = ctx.globalConfigPath ?? getGlobalConfigPath(ctx.env);
    await saveConfigFile(targetPath, toConfigFilePayload(config));
    config.loadedSources = Array.from(new Set([...config.loadedSources, targetPath]));
    print(
      `  ${style.green("✔")} ${t("setup.saved", { path: style.cyan(targetPath) })} ${style.gray(
        "(mode 0600)",
      )}`,
    );
  }

  return config;
}

// ---------------------------------------------------------------------------
// Guided First-Time Setup Wizard & Post-Launch Settings Editor
// ---------------------------------------------------------------------------

export async function runGuidedSetupWizard(
  config: ResolvedConfig,
  ctx: InteractiveContext,
): Promise<ResolvedConfig> {
  let updated: ResolvedConfig = { ...config, oauth: { ...config.oauth } };
  let t = createTranslator(updated.language);

  // Step 0: Let user pick language right away if desired
  updated.language = await promptLanguagePicker(updated.language, t);
  t = createTranslator(updated.language);

  // Step 1: Choose authentication method (OAuth PKCE / Device Flow / Static API Token)
  const authMethod = await selectPrompt<"browser" | "device" | "api-token">({
    message: t("oauth.methodPrompt"),
    hint: t("common.navHint"),
    options: [
      {
        value: "browser",
        label: t("oauth.methodBrowser"),
        hint: t("oauth.methodBrowserHint"),
      },
      {
        value: "device",
        label: t("oauth.methodDevice"),
        hint: t("oauth.methodDeviceHint"),
      },
      {
        value: "api-token",
        label: t("oauth.methodApiToken"),
        hint: t("oauth.methodApiTokenHint"),
      },
    ],
  });

  if (authMethod === "browser" || authMethod === "device") {
    updated = await runOAuthLoginFlow(updated, ctx, { flow: authMethod });
    if (!updated.accountId) {
      updated.accountId = await textPrompt({
        message: t("setup.accountId"),
        placeholder: t("setup.accountIdPlaceholder"),
        hint: t("setup.accountIdHint"),
        emptyLabel: t("common.empty"),
        validate: (v) => (v.trim().length < 8 ? t("setup.accountIdInvalid") : undefined),
        transform: (v) => v.trim(),
      });
    }
  } else {
    print("");
    print(
      renderBox(
        t("setup.boxTitle"),
        [
          t("setup.guideIntro"),
          `  ${style.brand("•")} Account → ${style.bold("Workers Scripts")} : Edit`,
          `  ${style.brand("•")} Account → ${style.bold("Workers KV Storage")} : Edit`,
          `  ${style.brand("•")} Account → ${style.bold("Workers R2 Storage")} : Edit`,
          "",
          style.gray(t("setup.guideNote")),
        ],
        { accent: "cyan" },
      ),
    );
    print("");

    updated.accountId = await textPrompt({
      message: t("setup.accountId"),
      defaultValue: updated.accountId || undefined,
      placeholder: t("setup.accountIdPlaceholder"),
      hint: t("setup.accountIdHint"),
      emptyLabel: t("common.empty"),
      validate: (v) => (v.trim().length < 8 ? t("setup.accountIdInvalid") : undefined),
      transform: (v) => v.trim(),
    });

    const newToken = await passwordPrompt({
      message: t("setup.apiToken"),
      placeholder:
        updated.authMode === "api-token" && updated.apiToken
          ? t("setup.apiTokenKeep")
          : t("setup.apiTokenPlaceholder"),
      allowEmpty: updated.authMode === "api-token" && Boolean(updated.apiToken),
      requiredMessage: t("common.enterValue"),
      unchangedLabel: t("common.unchanged"),
      validate: (v) => (v && v.trim().length < 16 ? t("setup.apiTokenShort") : undefined),
    });
    if (newToken) {
      updated.apiToken = newToken.trim();
      updated.authMode = "api-token";
    }
  }

  updated.workerName = await textPrompt({
    message: t("setup.workerName"),
    defaultValue: updated.workerName,
    emptyLabel: t("common.empty"),
    validate: (v) =>
      /^[a-z0-9][a-z0-9-]{0,62}$/.test(v) ? undefined : t("setup.workerInvalid"),
    transform: (v) => v.trim().toLowerCase(),
  });

  updated.r2BucketName = await textPrompt({
    message: t("setup.r2Bucket"),
    defaultValue: updated.r2BucketName,
    emptyLabel: t("common.empty"),
    validate: (v) =>
      /^[a-z0-9][a-z0-9-]{1,62}$/.test(v) ? undefined : t("setup.workerInvalid"),
    transform: (v) => v.trim().toLowerCase(),
  });

  updated.kvNamespaceTitle = await textPrompt({
    message: t("setup.kvTitle"),
    defaultValue: updated.kvNamespaceTitle,
    emptyLabel: t("common.empty"),
    validate: (v) => (v.trim() ? undefined : t("setup.kvInvalid")),
    transform: (v) => v.trim(),
  });

  const shouldTest = await confirmPrompt({
    message: t("setup.testNow"),
    initial: true,
    activeLabel: t("common.yes"),
    inactiveLabel: t("common.no"),
  });

  if (shouldTest) {
    await runConnectionDiagnostics(updated, t, ctx.client);
    print("");
  }

  const saveScope = await selectPrompt<"global" | "project" | "memory">({
    message: t("setup.saveWhere"),
    hint: t("common.navHint"),
    options: [
      {
        value: "global",
        label: t("setup.saveGlobal"),
        hint: ctx.globalConfigPath ?? getGlobalConfigPath(ctx.env),
      },
      {
        value: "project",
        label: t("setup.saveProject"),
        hint: join(ctx.cwd ?? process.cwd(), ".cfdroprc.json"),
      },
      {
        value: "memory",
        label: t("setup.saveMemory"),
      },
    ],
  });

  if (saveScope === "global" || saveScope === "project") {
    const targetPath =
      saveScope === "global"
        ? (ctx.globalConfigPath ?? getGlobalConfigPath(ctx.env))
        : join(ctx.cwd ?? process.cwd(), ".cfdroprc.json");
    await saveConfigFile(targetPath, toConfigFilePayload(updated));
    updated.loadedSources = Array.from(new Set([...updated.loadedSources, targetPath]));
    print(
      `  ${style.green("✔")} ${t("setup.saved", { path: style.cyan(targetPath) })} ${style.gray(
        "(mode 0600)",
      )}`,
    );
  }

  const deployNow = await confirmPrompt({
    message: t("setup.deployNow"),
    initial: false,
    activeLabel: t("common.yes"),
    inactiveLabel: t("common.no"),
  });
  if (deployNow) {
    await executeDeployWithSpinner(updated, t, ctx);
  }

  return updated;
}

export async function runSettingsMenu(
  initialConfig: ResolvedConfig,
  ctx: InteractiveContext,
): Promise<ResolvedConfig> {
  let config: ResolvedConfig = { ...initialConfig };
  let dirty = false;

  while (true) {
    const t = createTranslator(config.language);

    print("");
    const authModeLabel =
      config.authMode === "oauth"
        ? style.green(
            `${t("oauth.modeOAuth")}${
              config.oauthTokens?.userEmail ? ` (${config.oauthTokens.userEmail})` : ""
            }`,
          )
        : config.authMode === "api-token"
          ? t("oauth.modeApiToken")
          : style.yellow(t("oauth.modeNone"));

    print(
      renderBox(
        t("settings.boxTitle"),
        renderKeyValue([
          [t("settings.labelLang"), localeDisplayName(config.language)],
          [t("oauth.labelAuthMode"), authModeLabel],
          [t("settings.labelAccount"), config.accountId || style.yellow(t("common.notSet"))],
          [
            t("settings.labelToken"),
            config.apiToken
              ? maskSecret(config.apiToken, t("common.notSet"))
              : style.yellow(t("common.notSet")),
          ],
          [t("settings.labelWorker"), config.workerName],
          [t("settings.labelR2"), config.r2BucketName],
          [t("settings.labelKv"), config.kvNamespaceTitle],
          [t("settings.labelCache"), config.defaultCache],
          [
            t("settings.labelTrack"),
            config.defaultTrack ? style.green(t("common.on")) : style.gray(t("common.off")),
          ],
          [
            t("settings.labelDomain"),
            config.customDomain || style.gray(t("settings.domainDefault")),
          ],
          [t("settings.labelSiteTitle"), config.siteTitle],
        ]),
        { accent: dirty ? "brand" : "gray" },
      ),
    );
    print("");

    let choice: string;
    try {
      choice = await selectPrompt<string>({
        message: dirty ? t("settings.menuDirty") : t("settings.menuTitle"),
        hint: t("common.navHint"),
        options: [
          {
            value: "wizard",
            label: t("settings.optWizard"),
            hint: t("settings.optWizardHint"),
          },
          {
            value: "oauth-login",
            label: t("settings.optOAuthLogin"),
            hint: config.oauth.clientId || "PKCE / Device Code",
          },
          ...(config.oauthTokens
            ? [
                {
                  value: "oauth-logout",
                  label: t("settings.optOAuthLogout"),
                  hint: config.oauthTokens.userEmail || config.oauthTokens.clientId,
                },
              ]
            : []),
          {
            value: "lang",
            label: t("settings.optLang"),
            hint: localeDisplayName(config.language),
          },
          {
            value: "auth",
            label: t("settings.optAuth"),
            hint: config.apiToken ? maskSecret(config.apiToken, t("common.notSet")) : t("common.notSet"),
          },
          {
            value: "resources",
            label: t("settings.optResources"),
            hint: `${config.workerName} / ${config.r2BucketName}`,
          },
          {
            value: "defaults",
            label: t("settings.optDefaults"),
            hint: `cache=${config.defaultCache}, track=${config.defaultTrack ? t("common.on") : t("common.off")}`,
          },
          {
            value: "test",
            label: t("settings.optTest"),
            hint: t("settings.optTestHint"),
          },
          {
            value: "save",
            label: dirty ? t("settings.optSaveDirty") : t("settings.optSave"),
            hint: t("settings.optSaveHint"),
          },
          {
            value: "back",
            label: t("common.back"),
          },
        ],
      });
    } catch (err) {
      if (err instanceof PromptCancelledError) {
        choice = "back";
      } else {
        throw err;
      }
    }

    if (choice === "back") {
      if (dirty) {
        try {
          const saveBeforeLeave = await confirmPrompt({
            message: t("settings.unsavedPrompt"),
            initial: true,
            activeLabel: t("common.yes"),
            inactiveLabel: t("common.no"),
          });
          if (saveBeforeLeave) {
            await promptSaveConfig(config, t, ctx);
            dirty = false;
          }
        } catch (err) {
          if (!(err instanceof PromptCancelledError)) throw err;
        }
      }
      return config;
    }

    try {
      if (choice === "wizard") {
        config = await runGuidedSetupWizard(config, ctx);
        dirty = false;
      } else if (choice === "oauth-login") {
        config = await runOAuthLoginFlow(config, ctx);
        dirty = true;
      } else if (choice === "oauth-logout") {
        const res = await logoutOAuth({
          tokenPath: config.oauthTokenPath,
          clientSecret: config.oauth.clientSecret,
        });
        config.oauthTokens = undefined;
        if (config.authMode === "oauth") {
          config.authMode = "none";
          config.apiToken = "";
        }
        print(
          res.removedLocalFile
            ? `  ${style.green("✔")} ${t("oauth.loggedOut")}`
            : `  ${style.gray(t("oauth.notLoggedIn"))}`,
        );
      } else if (choice === "lang") {
        const nextLang = await promptLanguagePicker(config.language, t);
        if (nextLang !== config.language) {
          config.language = nextLang;
          dirty = true;
          const nextT = createTranslator(nextLang);
          print(
            `  ${style.green("✔")} ${nextT("settings.langChanged", {
              lang: localeDisplayName(nextLang),
            })}`,
          );
        }
      } else if (choice === "auth") {
        config.accountId = await textPrompt({
          message: t("setup.accountId"),
          defaultValue: config.accountId || undefined,
          placeholder: t("setup.accountIdPlaceholder"),
          emptyLabel: t("common.empty"),
          validate: (v) => (v.trim() ? undefined : t("setup.accountIdInvalid")),
          transform: (v) => v.trim(),
        });
        const tok = await passwordPrompt({
          message: t("setup.apiToken"),
          placeholder:
            config.authMode === "api-token" && config.apiToken
              ? t("setup.apiTokenKeep")
              : t("setup.apiTokenPlaceholder"),
          allowEmpty: config.authMode === "api-token" && Boolean(config.apiToken),
          requiredMessage: t("common.enterValue"),
          unchangedLabel: t("common.unchanged"),
        });
        if (tok) {
          config.apiToken = tok.trim();
          config.authMode = "api-token";
        }
        dirty = true;
      } else if (choice === "resources") {
        config.workerName = await textPrompt({
          message: t("setup.workerName"),
          defaultValue: config.workerName,
          emptyLabel: t("common.empty"),
          validate: (v) =>
            /^[a-z0-9][a-z0-9-]{0,62}$/.test(v) ? undefined : t("setup.workerInvalid"),
          transform: (v) => v.trim().toLowerCase(),
        });
        config.r2BucketName = await textPrompt({
          message: t("setup.r2Bucket"),
          defaultValue: config.r2BucketName,
          emptyLabel: t("common.empty"),
          validate: (v) =>
            /^[a-z0-9][a-z0-9-]{1,62}$/.test(v) ? undefined : t("setup.workerInvalid"),
          transform: (v) => v.trim().toLowerCase(),
        });
        config.kvNamespaceTitle = await textPrompt({
          message: t("setup.kvTitle"),
          defaultValue: config.kvNamespaceTitle,
          emptyLabel: t("common.empty"),
          transform: (v) => v.trim(),
        });
        const customDomain = await textPrompt({
          message: t("settings.customDomainPrompt"),
          defaultValue: config.customDomain ?? "",
          placeholder: t("settings.customDomainPlaceholder"),
          emptyLabel: t("common.empty"),
          transform: (v) => v.trim().replace(/\/+$/, ""),
        });
        config.customDomain = customDomain || undefined;
        config.siteTitle = await textPrompt({
          message: t("settings.siteTitlePrompt"),
          defaultValue: config.siteTitle,
          emptyLabel: t("common.empty"),
          transform: (v) => v.trim() || "cfdrop",
        });
        dirty = true;
      } else if (choice === "defaults") {
        const cachePreset = await selectPrompt<string>({
          message: t("settings.defaultCachePrompt"),
          hint: t("common.navHint"),
          options: [
            { value: "no-store", label: "no-store", hint: t("upload.cacheNoStoreHint") },
            { value: "1h", label: t("upload.cache1h"), hint: "public, max-age=3600" },
            { value: "1d", label: t("upload.cache1d"), hint: "public, max-age=86400" },
            { value: "7d", label: t("upload.cache7d"), hint: "public, max-age=604800" },
            { value: "30d", label: t("upload.cache30d"), hint: "public, max-age=2592000" },
            { value: "__custom__", label: t("upload.customInput") },
          ],
          initialIndex: 1,
        });
        if (cachePreset === "__custom__") {
          config.defaultCache = await textPrompt({
            message: t("upload.cacheCustomPrompt"),
            defaultValue: config.defaultCache,
            emptyLabel: t("common.empty"),
            validate: (v) => {
              try {
                parseCacheControl(v);
                return undefined;
              } catch (e) {
                return e instanceof Error ? e.message : t("common.errorTitle");
              }
            },
          });
        } else {
          config.defaultCache = cachePreset;
        }
        config.defaultTrack = await confirmPrompt({
          message: t("settings.defaultTrackPrompt"),
          initial: config.defaultTrack,
          activeLabel: t("common.on"),
          inactiveLabel: t("common.off"),
        });
        dirty = true;
      } else if (choice === "test") {
        await runConnectionDiagnostics(config, t, ctx.client);
        await pressAnyKey(t("common.pressAnyKey"));
      } else if (choice === "save") {
        const saved = await promptSaveConfig(config, t, ctx);
        if (saved) {
          dirty = false;
        }
      }
    } catch (err) {
      if (err instanceof PromptCancelledError) {
        print(`  ${style.gray(t("common.cancelled"))}`);
      } else {
        print(formatErrorBox(err, t, config.accountId));
        await pressAnyKey(t("common.pressAnyKey"));
      }
    }
  }
}

async function promptSaveConfig(
  config: ResolvedConfig,
  t: Translator,
  ctx: InteractiveContext,
): Promise<boolean> {
  const globalPath = ctx.globalConfigPath ?? getGlobalConfigPath(ctx.env);
  const projectPath = join(ctx.cwd ?? process.cwd(), ".cfdroprc.json");

  const target = await selectPrompt<"global" | "project">({
    message: t("settings.saveTargetPrompt"),
    hint: t("common.navHint"),
    options: [
      { value: "global", label: t("setup.saveGlobal"), hint: globalPath },
      { value: "project", label: t("setup.saveProject"), hint: projectPath },
    ],
  });

  const filePath = target === "global" ? globalPath : projectPath;
  await saveConfigFile(filePath, toConfigFilePayload(config));
  config.loadedSources = Array.from(new Set([...config.loadedSources, filePath]));
  print(
    `  ${style.green("✔")} ${t("setup.saved", { path: style.cyan(filePath) })} ${style.gray(
      "(mode 0600)",
    )}`,
  );
  return true;
}

// ---------------------------------------------------------------------------
// Interactive Upload Flow
// ---------------------------------------------------------------------------

async function runUploadWizard(
  config: ResolvedConfig,
  t: Translator,
  ctx: InteractiveContext,
): Promise<void> {
  print("");
  let fileSize = 0;
  const filePath = await textPrompt({
    message: t("upload.filePrompt"),
    placeholder: t("upload.filePlaceholder"),
    hint: t("upload.fileHint"),
    emptyLabel: t("common.empty"),
    transform: cleanFilePathInput,
    validate: async (value) => {
      if (!value) return t("upload.fileEmpty");
      try {
        const info = await stat(value);
        if (!info.isFile()) return t("upload.fileIsDir");
        fileSize = info.size;
        return undefined;
      } catch {
        return t("upload.fileNotFound", { path: value });
      }
    },
  });

  const fileName = basename(filePath);
  const detectedMime = detectMimeType(fileName);
  print(
    `  ${style.rail("│")}  ${style.gray(
      t("upload.detected", { name: fileName, size: formatBytes(fileSize), mime: detectedMime }),
    )}`,
  );

  const rawSlug = await textPrompt({
    message: t("upload.slugPrompt"),
    placeholder: t("upload.slugPlaceholder"),
    emptyLabel: t("upload.slugAuto"),
    validate: (v) => {
      if (!v.trim()) return undefined;
      try {
        normalizeSlug(v);
        return undefined;
      } catch (e) {
        return e instanceof Error ? e.message : t("common.errorTitle");
      }
    },
    transform: (v) => v.trim(),
  });

  // Cache selection
  const cacheChoice = await selectPrompt<string>({
    message: t("upload.cachePrompt"),
    hint: t("common.navHint"),
    options: [
      {
        value: config.defaultCache,
        label: t("upload.cacheDefault", { preset: config.defaultCache }),
        hint: parseCacheControl(config.defaultCache),
      },
      { value: "no-store", label: "no-store", hint: t("upload.cacheNoStoreHint") },
      { value: "1h", label: t("upload.cache1h"), hint: "public, max-age=3600" },
      { value: "1d", label: t("upload.cache1d"), hint: "public, max-age=86400" },
      { value: "7d", label: t("upload.cache7d"), hint: "public, max-age=604800" },
      { value: "__custom__", label: t("upload.customInput") },
    ],
  });

  const cache =
    cacheChoice === "__custom__"
      ? await textPrompt({
          message: t("upload.cacheCustomPrompt"),
          emptyLabel: t("common.empty"),
          validate: (v) => {
            try {
              parseCacheControl(v);
              return undefined;
            } catch (e) {
              return e instanceof Error ? e.message : t("common.errorTitle");
            }
          },
        })
      : cacheChoice;

  // Expiration selection
  const expChoice = await selectPrompt<string>({
    message: t("upload.expiresPrompt"),
    hint: t("common.navHint"),
    options: [
      { value: "", label: t("upload.expiresNever"), hint: t("upload.expiresNeverHint") },
      { value: "1h", label: t("upload.expires1h") },
      { value: "24h", label: t("upload.expires24h") },
      { value: "7d", label: t("upload.expires7d") },
      { value: "30d", label: t("upload.expires30d") },
      { value: "__custom__", label: t("upload.expiresCustom") },
    ],
  });

  const expires =
    expChoice === "__custom__"
      ? await textPrompt({
          message: t("upload.expiresCustomPrompt"),
          emptyLabel: t("common.empty"),
          validate: (v) => {
            try {
              parseExpiration(v);
              return undefined;
            } catch (e) {
              return e instanceof Error ? e.message : t("common.errorTitle");
            }
          },
        })
      : expChoice || undefined;

  // Password protection
  const usePassword = await confirmPrompt({
    message: t("upload.passwordConfirm"),
    initial: false,
    activeLabel: t("upload.passwordYes"),
    inactiveLabel: t("upload.passwordNo"),
  });

  let password: string | undefined;
  if (usePassword) {
    password = await passwordPrompt({
      message: t("upload.passwordInput"),
      hint: t("upload.passwordHint"),
      requiredMessage: t("common.enterValue"),
      unchangedLabel: t("common.unchanged"),
    });
    await passwordPrompt({
      message: t("upload.passwordRepeat"),
      requiredMessage: t("common.enterValue"),
      unchangedLabel: t("common.unchanged"),
      validate: (v) => (v !== password ? t("upload.passwordMismatch") : undefined),
    });
  }

  // Tracker toggle
  const track = await confirmPrompt({
    message: t("upload.trackConfirm"),
    initial: config.defaultTrack,
    activeLabel: t("common.on"),
    inactiveLabel: t("common.off"),
  });

  // Summary confirmation card
  const effectiveCache = password ? t("upload.cacheForcedPrivate") : parseCacheControl(cache);
  print("");
  print(
    renderBox(
      t("upload.confirmTitle"),
      renderKeyValue([
        [t("upload.labelFile"), `${fileName} (${formatBytes(fileSize)})`],
        [t("upload.labelMime"), detectedMime],
        [t("upload.labelWorker"), config.workerName],
        [t("upload.labelSlug"), rawSlug || style.gray(t("upload.slugAuto"))],
        [t("upload.labelCache"), effectiveCache],
        [t("upload.labelExpires"), expires ?? style.gray(t("upload.expiresNever"))],
        [
          t("upload.labelPassword"),
          password ? style.green(t("upload.passwordEnabled")) : style.gray(t("common.none")),
        ],
        [t("upload.labelTracker"), track ? style.green(t("common.on")) : style.gray(t("common.off"))],
      ]),
      { accent: "cyan" },
    ),
  );
  print("");

  const confirmed = await confirmPrompt({
    message: t("upload.confirmProceed"),
    initial: true,
    activeLabel: t("upload.confirmBtn"),
    inactiveLabel: t("common.cancel"),
  });
  if (!confirmed) return;

  const spinner = new Spinner(t("upload.preparing")).start();
  try {
    const result = await uploadFileFromPath(
      config,
      filePath,
      {
        slug: rawSlug || undefined,
        cache,
        expires,
        password,
        track,
        onProgress: (ev) => spinner.update(ev.message),
      },
      ctx.client,
    );
    spinner.succeed(t("upload.doneSpinner"));

    const clipboardFn = ctx.copyClipboard ?? copyToClipboard;
    const copied = await clipboardFn(result.publicUrl);

    const storageLabel =
      result.storageBackend === "r2"
        ? t("upload.storageR2")
        : result.r2FallbackUsed
          ? style.yellow(t("upload.storageKvFallback"))
          : t("upload.storageKv");

    const summaryRows: Array<[string, string]> = [
      [
        t("upload.labelPublicUrl"),
        `${style.bold(style.cyan(result.publicUrl))}${
          copied ? `  ${style.badgeGreen(t("common.copiedBadge"))}` : ""
        }`,
      ],
      [t("upload.labelFile"), `${result.metadata.fileName} (${formatBytes(result.metadata.size)})`],
      [t("upload.labelStorage"), storageLabel],
      [t("upload.labelCache"), result.effectiveCacheControl],
    ];
    if (result.metadata.expiresAt) {
      summaryRows.push([t("upload.labelExpires"), result.metadata.expiresAt]);
    }
    if (result.metadata.passwordHash) {
      summaryRows.push([t("upload.labelPassword"), style.green(t("upload.passwordAuthCookie"))]);
    }
    summaryRows.push([
      t("upload.labelTracker"),
      result.metadata.trackingEnabled ? style.green(t("common.on")) : style.gray(t("common.off")),
    ]);

    print("");
    print(renderBox(t("upload.doneTitle"), renderKeyValue(summaryRows), { accent: "green" }));
  } catch (err) {
    spinner.fail(t("upload.failed"));
    print(formatErrorBox(err, t, config.accountId));
  }

  await pressAnyKey(t("common.pressAnyKey"));
}

// ---------------------------------------------------------------------------
// Interactive File Manager Flow (List / Copy URL / Stats / Delete)
// ---------------------------------------------------------------------------

async function runFileManager(
  config: ResolvedConfig,
  t: Translator,
  ctx: InteractiveContext,
): Promise<void> {
  const activeConfig = ctx.client ? config : await resolveValidAuthConfig(config);
  const client =
    ctx.client ??
    new CloudflareClient({
      accountId: activeConfig.accountId,
      apiToken: activeConfig.apiToken,
    });

  while (true) {
    const spinner = new Spinner(t("files.loading")).start();
    let files: FileMetadata[];
    let baseUrl: string;
    try {
      [files, baseUrl] = await Promise.all([
        listFiles(config, client),
        resolveWorkerBaseUrl(config, client),
      ]);
      spinner.stop();
    } catch (err) {
      spinner.fail(t("files.loadFailed"));
      print(formatErrorBox(err, t, config.accountId));
      await pressAnyKey(t("common.pressAnyKey"));
      return;
    }

    if (files.length === 0) {
      print("");
      print(renderBox(t("files.title"), [style.gray(t("files.empty"))], { accent: "gray" }));
      await pressAnyKey(t("common.pressAnyKey"));
      return;
    }

    let selected: FileMetadata | null;
    try {
      selected = await selectPrompt<FileMetadata | null>({
        message: t("files.selectPrompt", { count: files.length }),
        hint: t("common.navHint"),
        options: [
          ...files.map((file) => {
            const badges = [
              formatBytes(file.size),
              file.passwordHash ? "🔒" : null,
              file.trackingEnabled ? "📊" : null,
              file.expiresAt ? "⏳" : null,
            ]
              .filter(Boolean)
              .join(" ");
            return {
              value: file,
              label: `${file.slug}  (${file.fileName})`,
              hint: badges,
            };
          }),
          { value: null, label: t("common.back") },
        ],
      });
    } catch (err) {
      if (err instanceof PromptCancelledError) return;
      throw err;
    }

    if (!selected) return;

    const encodedPath = selected.slug
      .split("/")
      .map((s) => encodeURIComponent(s))
      .join("/");
    const publicUrl = `${baseUrl}/${encodedPath}`;

    print("");
    print(
      renderBox(
        t("files.detailTitle", { slug: selected.slug }),
        renderKeyValue([
          [t("upload.labelPublicUrl"), style.cyan(publicUrl)],
          [t("files.labelFileName"), `${selected.fileName} (${formatBytes(selected.size)})`],
          [t("upload.labelMime"), selected.contentType],
          [
            t("upload.labelCache"),
            selected.passwordHash ? "private, no-store" : selected.cacheControl,
          ],
          [t("files.labelCreated"), selected.createdAt],
          [t("upload.labelExpires"), selected.expiresAt ?? style.gray(t("upload.expiresNever"))],
          [
            t("upload.labelPassword"),
            selected.passwordHash ? style.green(t("common.on")) : style.gray(t("common.none")),
          ],
          [
            t("upload.labelTracker"),
            selected.trackingEnabled ? style.green(t("common.on")) : style.gray(t("common.off")),
          ],
        ]),
        { accent: "brand" },
      ),
    );
    print("");

    let action: string;
    try {
      action = await selectPrompt<string>({
        message: t("files.actionPrompt"),
        hint: t("common.navHint"),
        options: [
          { value: "copy", label: t("files.actionCopy") },
          { value: "stats", label: t("files.actionStats") },
          { value: "delete", label: t("files.actionDelete") },
          { value: "back", label: t("files.actionBack") },
        ],
      });
    } catch (err) {
      if (err instanceof PromptCancelledError) continue;
      throw err;
    }

    if (action === "copy") {
      const clipboardFn = ctx.copyClipboard ?? copyToClipboard;
      const ok = await clipboardFn(publicUrl);
      print(
        ok
          ? `  ${style.green("✔")} ${t("files.copied", { url: style.cyan(publicUrl) })}`
          : `  ${style.yellow("!")} ${t("files.copyUnsupported", { url: publicUrl })}`,
      );
      await pressAnyKey(t("common.pressAnyKey"));
    } else if (action === "stats") {
      const statsSpinner = new Spinner(t("files.statsLoading")).start();
      try {
        const stats = await getFileStats(config, selected.slug, client);
        statsSpinner.stop();
        if (!stats) {
          print(
            renderBox(t("files.statsTitle"), [style.gray(t("files.statsEmpty"))], {
              accent: "gray",
            }),
          );
        } else {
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
            for (const ev of stats.recent.slice(0, 5)) {
              const loc = `${ev.country}${ev.region ? `/${ev.region}` : ""}`;
              lines.push(
                `  ${style.gray(ev.accessedAt)}  ${style.brand(loc)}  ${style.gray(
                  (ev.userAgent ?? "-").slice(0, 42),
                )}`,
              );
            }
          }
          print(
            renderBox(t("files.statsTitleSlug", { slug: stats.slug }), lines, { accent: "cyan" }),
          );
        }
      } catch (err) {
        statsSpinner.fail(t("files.statsFailed"));
        print(formatErrorBox(err, t, config.accountId));
      }
      await pressAnyKey(t("common.pressAnyKey"));
    } else if (action === "delete") {
      try {
        const reallyDelete = await confirmPrompt({
          message: t("files.deleteConfirm", { slug: selected.slug }),
          initial: false,
          activeLabel: t("files.deleteBtn"),
          inactiveLabel: t("common.cancel"),
        });
        if (reallyDelete) {
          const delSpinner = new Spinner(t("files.deleting", { slug: selected.slug })).start();
          await deleteFile(config, selected.slug, client);
          delSpinner.succeed(t("files.deleted", { slug: selected.slug }));
          await pressAnyKey(t("common.pressAnyKey"));
        }
      } catch (err) {
        if (!(err instanceof PromptCancelledError)) {
          print(formatErrorBox(err, t, config.accountId));
          await pressAnyKey(t("common.pressAnyKey"));
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Gateway Deploy & Health Check Flow
// ---------------------------------------------------------------------------

async function executeDeployWithSpinner(
  config: ResolvedConfig,
  t: Translator,
  ctx: InteractiveContext,
  rotateAuthSecret: boolean = false,
): Promise<void> {
  const spinner = new Spinner(t("gateway.deploying")).start();
  try {
    const result = await deployGateway({
      config,
      client: ctx.client,
      rotateAuthSecret,
      onProgress: (ev) => spinner.update(ev.message),
    });
    spinner.succeed(t("gateway.deploySuccess"));
    print("");
    print(
      renderBox(
        t("gateway.deployTitle"),
        renderKeyValue([
          [t("settings.labelWorker"), result.workerName],
          [t("gateway.labelUrl"), style.cyan(result.workerBaseUrl)],
          [
            t("gateway.labelKv"),
            `${result.kvNamespaceTitle} (${result.kvNamespaceId})${
              result.created.kvNamespace ? ` ${style.badgeGreen(t("common.createdBadge"))}` : ""
            }`,
          ],
          [
            t("upload.labelStorage"),
            result.storageBackend === "r2"
              ? `${result.r2BucketName}${
                  result.created.r2Bucket ? ` ${style.badgeGreen(t("common.createdBadge"))}` : ""
                }`
              : result.r2FallbackUsed
                ? style.yellow(t("upload.storageKvFallback"))
                : t("upload.storageKv"),
          ],
        ]),
        { accent: "green" },
      ),
    );
  } catch (err) {
    spinner.fail(t("gateway.deployFailed"));
    print(formatErrorBox(err, t, config.accountId));
  }
}

async function runGatewayMenu(
  config: ResolvedConfig,
  t: Translator,
  ctx: InteractiveContext,
): Promise<void> {
  let action: string;
  try {
    action = await selectPrompt<string>({
      message: t("gateway.menuPrompt", { worker: config.workerName }),
      hint: t("common.navHint"),
      options: [
        {
          value: "deploy",
          label: t("gateway.optDeploy"),
          hint: t("gateway.optDeployHint"),
        },
        {
          value: "health",
          label: t("gateway.optHealth"),
          hint: t("gateway.optHealthHint"),
        },
        {
          value: "rotate",
          label: t("gateway.optRotate"),
          hint: t("gateway.optRotateHint"),
        },
        {
          value: "emit",
          label: t("gateway.optEmit"),
          hint: t("gateway.optEmitHint"),
        },
        { value: "back", label: t("common.back") },
      ],
    });
  } catch (err) {
    if (err instanceof PromptCancelledError) return;
    throw err;
  }

  if (action === "back") return;

  if (action === "deploy") {
    await executeDeployWithSpinner(config, t, ctx, false);
    await pressAnyKey(t("common.pressAnyKey"));
  } else if (action === "rotate") {
    try {
      const ok = await confirmPrompt({
        message: t("gateway.rotateConfirm"),
        initial: false,
        activeLabel: t("common.yes"),
        inactiveLabel: t("common.no"),
      });
      if (ok) {
        await executeDeployWithSpinner(config, t, ctx, true);
        await pressAnyKey(t("common.pressAnyKey"));
      }
    } catch (err) {
      if (!(err instanceof PromptCancelledError)) throw err;
    }
  } else if (action === "health") {
    const spinner = new Spinner(t("gateway.healthChecking")).start();
    try {
      const active = ctx.client ? config : await resolveValidAuthConfig(config);
      const client =
        ctx.client ??
        new CloudflareClient({ accountId: active.accountId, apiToken: active.apiToken });
      const baseUrl = await resolveWorkerBaseUrl(config, client);
      const res = await fetch(`${baseUrl}/_health`);
      const text = await res.text();
      if (res.ok) {
        spinner.succeed(
          t("gateway.healthOk", { status: res.status, url: `${baseUrl}/_health` }),
        );
        print(`  ${style.gray(text)}`);
      } else {
        spinner.fail(
          t("gateway.healthErr", { status: res.status, url: `${baseUrl}/_health` }),
        );
      }
    } catch (err) {
      spinner.fail(t("gateway.healthFail"));
      print(formatErrorBox(err, t, config.accountId));
    }
    await pressAnyKey(t("common.pressAnyKey"));
  } else if (action === "emit") {
    try {
      const outPath = await textPrompt({
        message: t("gateway.emitPrompt"),
        defaultValue: "./dist-gateway.js",
        emptyLabel: t("common.empty"),
        transform: cleanFilePathInput,
      });
      const bundle = await generateGatewayWorker({
        kvNamespaceId: config.kvNamespaceId ?? "REPLACE_WITH_KV_NAMESPACE_ID",
        r2BucketName: config.r2BucketName,
        siteTitle: config.siteTitle,
        defaultLanguage: config.language,
        compatibilityDate: config.compatibilityDate,
      });
      await writeFile(outPath, bundle.jsModule, "utf8");
      print(`  ${style.green("✔")} ${t("gateway.emitted", { path: style.cyan(outPath) })}`);
      await pressAnyKey(t("common.pressAnyKey"));
    } catch (err) {
      if (!(err instanceof PromptCancelledError)) {
        print(formatErrorBox(err, t, config.accountId));
        await pressAnyKey(t("common.pressAnyKey"));
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main Interactive Application Loop
// ---------------------------------------------------------------------------

export async function runInteractiveApp(ctx: InteractiveContext = {}): Promise<number> {
  let config = await loadConfig({
    cwd: ctx.cwd,
    env: ctx.env,
    globalConfigPath: ctx.globalConfigPath,
    overrides: ctx.initialLanguage ? { language: ctx.initialLanguage } : undefined,
  });

  let t = createTranslator(config.language);
  print(
    renderBanner(
      DEFAULTS.GATEWAY_VERSION,
      buildStatusLine(config, t),
      t("banner.tagline"),
      t("banner.title"),
    ),
  );

  // First-run onboarding prompt if credentials are missing
  if (!hasCredentials(config)) {
    try {
      const startSetup = await confirmPrompt({
        message: t("onboarding.prompt"),
        initial: true,
        activeLabel: t("onboarding.start"),
        inactiveLabel: t("onboarding.later"),
      });
      if (startSetup) {
        config = await runGuidedSetupWizard(config, ctx);
        t = createTranslator(config.language);
      }
    } catch (err) {
      if (err instanceof PromptCancelledError) {
        print(`\n  ${style.gray(t("common.goodbye"))}\n`);
        return 0;
      }
      print(formatErrorBox(err, t, config.accountId));
    }
  }

  while (true) {
    t = createTranslator(config.language);
    print("");
    const ready = hasCredentials(config);

    let menuChoice: string;
    try {
      menuChoice = await selectPrompt<string>({
        message: t("menu.prompt"),
        hint: t("common.navHint"),
        options: [
          {
            value: "upload",
            label: t("menu.upload"),
            hint: ready
              ? t("menu.uploadHintReady", { worker: config.workerName })
              : t("menu.uploadHintLocked"),
            disabled: !ready,
          },
          {
            value: "manage",
            label: t("menu.manage"),
            hint: ready ? t("menu.manageHintReady") : t("menu.manageHintLocked"),
            disabled: !ready,
          },
          {
            value: "gateway",
            label: t("menu.gateway"),
            hint: ready ? config.workerName : t("menu.manageHintLocked"),
            disabled: !ready,
          },
          {
            value: "settings",
            label: t("menu.settings"),
            hint: ready
              ? t("menu.settingsHintReady", {
                  token: maskSecret(config.apiToken, t("common.notSet")),
                  lang: LOCALE_INFO[config.language].nativeName,
                })
              : t("menu.settingsHintLocked"),
          },
          {
            value: "language",
            label: t("menu.language"),
            hint: localeDisplayName(config.language),
          },
          {
            value: "exit",
            label: t("menu.exit"),
          },
        ],
        initialIndex: ready ? 0 : 3,
      });
    } catch (err) {
      if (err instanceof PromptCancelledError) {
        print(`\n  ${style.gray(t("common.exited"))}\n`);
        return 0;
      }
      throw err;
    }

    if (menuChoice === "exit") {
      print(`\n  ${style.gray(t("common.exited"))}\n`);
      return 0;
    }

    try {
      if (menuChoice === "upload") {
        await runUploadWizard(config, t, ctx);
      } else if (menuChoice === "manage") {
        await runFileManager(config, t, ctx);
      } else if (menuChoice === "gateway") {
        await runGatewayMenu(config, t, ctx);
      } else if (menuChoice === "settings") {
        config = await runSettingsMenu(config, ctx);
        t = createTranslator(config.language);
        print(
          renderBanner(
            DEFAULTS.GATEWAY_VERSION,
            buildStatusLine(config, t),
            t("banner.tagline"),
            t("banner.title"),
          ),
        );
      } else if (menuChoice === "language") {
        const nextLang = await promptLanguagePicker(config.language, t);
        if (nextLang !== config.language) {
          config.language = nextLang;
          t = createTranslator(config.language);
          print(
            `  ${style.green("✔")} ${t("settings.langChanged", {
              lang: localeDisplayName(nextLang),
            })}`,
          );
          // Offer quick save if user wants this language persisted
          const persist = await confirmPrompt({
            message: t("settings.unsavedPrompt"),
            initial: true,
            activeLabel: t("common.yes"),
            inactiveLabel: t("common.no"),
          });
          if (persist) {
            await promptSaveConfig(config, t, ctx);
          }
          print(
            renderBanner(
              DEFAULTS.GATEWAY_VERSION,
              buildStatusLine(config, t),
              t("banner.tagline"),
              t("banner.title"),
            ),
          );
        }
      }
    } catch (err) {
      if (err instanceof PromptCancelledError) {
        print(`  ${style.gray(t("common.returnedMain"))}`);
      } else {
        print(formatErrorBox(err, t, config.accountId));
        await pressAnyKey(t("common.pressAnyKey"));
      }
    }
  }
}

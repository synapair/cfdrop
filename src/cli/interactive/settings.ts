/**
 * Interactive guided setup wizard and settings editor menu.
 */

import { join } from "node:path";
import {
  getGlobalConfigPath,
  logoutOAuth,
  parseCacheControl,
  saveConfigFile,
} from "../../core/index.ts";
import type { ResolvedConfig } from "../../core/index.ts";
import { createTranslator } from "../i18n/index.ts";
import type { Translator } from "../i18n/index.ts";
import {
  PromptCancelledError,
  confirmPrompt,
  maskSecret,
  passwordPrompt,
  pressAnyKey,
  renderBox,
  renderKeyValue,
  selectPrompt,
  style,
  textPrompt,
} from "../ui.ts";
import { runOAuthLoginFlow } from "./auth.ts";
import { executeDeployWithSpinner } from "./gateway.ts";
import {
  formatErrorBox,
  localeDisplayName,
  print,
  promptLanguagePicker,
  runConnectionDiagnostics,
  toConfigFilePayload,
} from "./helpers.ts";
import type { InteractiveContext } from "./helpers.ts";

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

export async function promptSaveConfig(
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

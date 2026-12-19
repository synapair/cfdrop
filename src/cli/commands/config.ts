import { getGlobalConfigPath, saveConfigFile } from "../../core/index.ts";
import { runGuidedSetupWizard, runSettingsMenu } from "../interactive/index.ts";
import { PromptCancelledError, maskSecret, renderBox, renderKeyValue, style } from "../ui.ts";
import type { CliCommandContext } from "./context.ts";

export async function handleSetupOrSettings(
  ctx: CliCommandContext,
  mode: "setup" | "settings",
): Promise<number> {
  const { config, t, interactive, interactiveCtx, out, errOut } = ctx;
  if (!interactive) {
    errOut(t("cli.setupNeedTty"));
    return 1;
  }
  try {
    if (mode === "setup") {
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

export async function handleConfig(ctx: CliCommandContext): Promise<number> {
  const { config, t, values, args, interactive, interactiveCtx, out } = ctx;

  if (args[0] === "init") {
    const targetPath = values.global
      ? (ctx.globalConfigPath ?? getGlobalConfigPath(ctx.env))
      : `${ctx.cwd ?? process.cwd()}/.cfdroprc.json`;
    await saveConfigFile(targetPath, {
      accountId: config.accountId || "YOUR_CLOUDFLARE_ACCOUNT_ID",
      apiToken: config.apiToken || "YOUR_CLOUDFLARE_API_TOKEN",
      workerName: config.workerName,
      r2BucketName: config.r2BucketName,
      storageMode: config.storageMode,
      kvNamespaceTitle: config.kvNamespaceTitle,
      defaultCache: config.defaultCache,
      defaultTrack: config.defaultTrack,
      siteTitle: config.siteTitle,
      language: config.language,
    });
    out(t("cli.createdConfig", { path: targetPath }));
    return 0;
  }

  // If interactive TTY and no `show` / `--json`, open the interactive settings editor
  if (interactive && !values.json && args[0] !== "show") {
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
    storageMode: config.storageMode,
    kvNamespaceId: config.kvNamespaceId ?? t("settings.kvAutoResolve"),
    kvNamespaceTitle: config.kvNamespaceTitle,
    defaultCache: config.defaultCache,
    defaultTrack: config.defaultTrack,
    siteTitle: config.siteTitle,
    customDomain: config.customDomain ?? t("settings.domainDefault"),
    loadedSources: config.loadedSources,
  };

  if (values.json || !interactive) {
    out(JSON.stringify(display, null, 2));
    return 0;
  }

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
          display.loadedSources.length > 0 ? display.loadedSources.join(", ") : t("common.none"),
        ],
      ]),
      { accent: "brand" },
    ),
  );
  return 0;
}

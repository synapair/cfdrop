/**
 * Main interactive TUI dashboard entrypoint and public re-exports.
 */

import { DEFAULTS, LOCALE_INFO, loadConfig } from "../../core/index.ts";
import { createTranslator } from "../i18n/index.ts";
import {
  PromptCancelledError,
  confirmPrompt,
  maskSecret,
  pressAnyKey,
  renderBanner,
  selectPrompt,
  style,
} from "../ui.ts";
import { runFileManager } from "./files.ts";
import { runGatewayMenu } from "./gateway.ts";
import {
  buildStatusLine,
  formatErrorBox,
  hasCredentials,
  localeDisplayName,
  print,
  promptLanguagePicker,
} from "./helpers.ts";
import type { InteractiveContext } from "./helpers.ts";
import { promptSaveConfig, runGuidedSetupWizard, runSettingsMenu } from "./settings.ts";
import { runUploadWizard } from "./upload.ts";

export type { InteractiveContext } from "./helpers.ts";
export { promptLanguagePicker } from "./helpers.ts";
export type { RunOAuthLoginOptions } from "./auth.ts";
export { runOAuthLoginFlow } from "./auth.ts";
export { runGuidedSetupWizard, runSettingsMenu } from "./settings.ts";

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

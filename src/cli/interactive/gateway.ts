/**
 * Interactive Gateway Worker deployment & inspection menu.
 */

import { writeFile } from "node:fs/promises";
import {
  CloudflareClient,
  deployGateway,
  generateGatewayWorker,
  resolveValidAuthConfig,
  resolveWorkerBaseUrl,
} from "../../core/index.ts";
import type { ResolvedConfig } from "../../core/index.ts";
import type { Translator } from "../i18n/index.ts";
import {
  PromptCancelledError,
  Spinner,
  cleanFilePathInput,
  confirmPrompt,
  pressAnyKey,
  renderBox,
  renderKeyValue,
  selectPrompt,
  style,
  textPrompt,
} from "../ui.ts";
import { formatErrorBox, print } from "./helpers.ts";
import type { InteractiveContext } from "./helpers.ts";

// ---------------------------------------------------------------------------
// Gateway Deploy & Health Check Flow
// ---------------------------------------------------------------------------

export async function executeDeployWithSpinner(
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

export async function runGatewayMenu(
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
        defaultValue: "./cfdrop-worker.js",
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

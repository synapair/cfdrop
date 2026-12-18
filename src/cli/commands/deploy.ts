import { writeFile } from "node:fs/promises";
import { deployGateway, generateGatewayWorker } from "../../core/index.ts";
import { renderBox, renderKeyValue, style } from "../ui.ts";
import { createProgressReporter, formatStorageLabel } from "./context.ts";
import type { CliCommandContext } from "./context.ts";

export async function handleDeploy(ctx: CliCommandContext): Promise<number> {
  const { config, t, values, out } = ctx;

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

  const { spinner, onProgress } = createProgressReporter(ctx, t("gateway.deploying"));

  try {
    const result = await deployGateway({
      config,
      client: ctx.client,
      rotateAuthSecret: values["rotate-secret"],
      onProgress,
    });
    spinner?.succeed(t("gateway.deploySuccess"));

    if (values.json) {
      out(JSON.stringify(result, null, 2));
      return 0;
    }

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
            formatStorageLabel(t, result.storageBackend, result.r2FallbackUsed, result.r2BucketName),
          ],
        ]),
        { accent: "green" },
      ),
    );
    return 0;
  } catch (err) {
    spinner?.fail(t("gateway.deployFailed"));
    throw err;
  }
}

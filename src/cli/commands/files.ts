import { resolve } from "node:path";
import {
  appendUploadHistory,
  deleteFile,
  getFileStats,
  getUploadHistoryPath,
  listFiles,
  removeUploadHistoryEntry,
  uploadFileFromPath,
} from "../../core/index.ts";
import { formatBytes, renderBarChart, renderBox, renderKeyValue, style } from "../ui.ts";
import { createProgressReporter, formatStorageLabel } from "./context.ts";
import type { CliCommandContext } from "./context.ts";

export async function handleUpload(ctx: CliCommandContext): Promise<number> {
  const { config, t, values, args, out, errOut, clipboardFn } = ctx;
  const filePath = args[0];
  if (!filePath) {
    errOut(t("cli.needFile"));
    return 1;
  }

  const { spinner, onProgress } = createProgressReporter(ctx, t("upload.preparing"));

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
      ctx.client,
    );
    spinner?.succeed(t("upload.doneSpinner"));

    try {
      await appendUploadHistory(
        {
          id: `${Date.now()}-${result.metadata.slug}`,
          slug: result.metadata.slug,
          publicUrl: result.publicUrl,
          workerName: config.workerName,
          fileName: result.metadata.fileName,
          contentType: result.metadata.contentType,
          size: result.metadata.size,
          storageBackend: result.storageBackend,
          cacheControl: result.metadata.cacheControl,
          effectiveCacheControl: result.effectiveCacheControl,
          ...(result.metadata.expiresAt ? { expiresAt: result.metadata.expiresAt } : {}),
          passwordProtected: Boolean(result.metadata.passwordHash),
          trackingEnabled: result.metadata.trackingEnabled,
          uploadedAt: result.metadata.createdAt,
          sourcePath: resolve(ctx.cwd ?? process.cwd(), filePath),
        },
        { filePath: getUploadHistoryPath(ctx.env, ctx.globalConfigPath) },
      );
    } catch {
      // Never fail CLI upload if local history file cannot be written
    }

    const copied = values["no-copy"] ? false : await clipboardFn(result.publicUrl);

    if (values.json) {
      out(JSON.stringify({ ...result, copiedToClipboard: copied }, null, 2));
      return 0;
    }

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
      [
        t("upload.labelStorage"),
        formatStorageLabel(t, result.storageBackend, result.r2FallbackUsed),
      ],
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
    return 0;
  } catch (err) {
    spinner?.fail(t("upload.failed"));
    throw err;
  }
}

export async function handleList(ctx: CliCommandContext): Promise<number> {
  const { config, t, values, out } = ctx;
  const files = await listFiles(config, ctx.client);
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

export async function handleStats(ctx: CliCommandContext): Promise<number> {
  const { config, t, values, args, out, errOut } = ctx;
  const slug = args[0];
  if (!slug) {
    errOut(t("cli.needSlug", { cmd: "stats" }));
    return 1;
  }
  const stats = await getFileStats(config, slug, ctx.client);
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

export async function handleDelete(ctx: CliCommandContext): Promise<number> {
  const { config, t, values, args, out, errOut } = ctx;
  const slug = args[0];
  if (!slug) {
    errOut(t("cli.needSlug", { cmd: "delete" }));
    return 1;
  }
  const res = await deleteFile(config, slug, ctx.client);
  try {
    await removeUploadHistoryEntry(res.slug, {
      filePath: getUploadHistoryPath(ctx.env, ctx.globalConfigPath),
    });
  } catch {
    // Non-fatal
  }
  if (values.json) {
    out(JSON.stringify(res, null, 2));
  } else if (res.deleted) {
    out(`  ${style.green("✔")} ${t("files.deleted", { slug: res.slug })}`);
  } else {
    out(`  ${style.yellow("!")} ${t("files.notFound", { slug: res.slug })}`);
  }
  return 0;
}

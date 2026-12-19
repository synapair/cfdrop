/**
 * Interactive hosted file browser (copy URL, view country stats, delete).
 */

import {
  CloudflareClient,
  deleteFile,
  getFileStats,
  getUploadHistoryPath,
  listFiles,
  removeUploadHistoryEntry,
  resolveValidAuthConfig,
  resolveWorkerBaseUrl,
} from "../../core/index.ts";
import type { FileMetadata, ResolvedConfig } from "../../core/index.ts";
import { copyToClipboard } from "../clipboard.ts";
import type { Translator } from "../i18n/index.ts";
import {
  PromptCancelledError,
  Spinner,
  confirmPrompt,
  formatBytes,
  pressAnyKey,
  renderBarChart,
  renderBox,
  renderKeyValue,
  selectPrompt,
  style,
} from "../ui.ts";
import { formatErrorBox, print } from "./helpers.ts";
import type { InteractiveContext } from "./helpers.ts";

// ---------------------------------------------------------------------------
// Interactive File Manager Flow (List / Copy URL / Stats / Delete)
// ---------------------------------------------------------------------------

export async function runFileManager(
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
          try {
            await removeUploadHistoryEntry(selected.slug, {
              filePath: getUploadHistoryPath(ctx.env, ctx.globalConfigPath),
            });
          } catch {
            // Non-fatal
          }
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

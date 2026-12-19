/**
 * Interactive file upload wizard (drag-and-drop path cleanup, options, progress, summary).
 */

import { stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import {
  appendUploadHistory,
  detectMimeType,
  getUploadHistoryPath,
  normalizeSlug,
  parseCacheControl,
  parseExpiration,
  uploadFileFromPath,
} from "../../core/index.ts";
import type { ResolvedConfig } from "../../core/index.ts";
import { copyToClipboard } from "../clipboard.ts";
import type { Translator } from "../i18n/index.ts";
import {
  Spinner,
  cleanFilePathInput,
  confirmPrompt,
  formatBytes,
  passwordPrompt,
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
// Interactive Upload Flow
// ---------------------------------------------------------------------------

export async function runUploadWizard(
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
      // Non-fatal
    }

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

/**
 * Implements `HostRpc` on top of `CfDropCoreService`, the same service the CLI and the web UI
 * use. Contains no Cloudflare logic of its own; see `protocol.ts` for the wire format.
 */

import { join } from "node:path";
import type { CfDropCoreService } from "../../core/service.ts";
import type { StagedUploadFile } from "../../shared/adapter.ts";
import { createAppTranslator, getAppMessages } from "../../shared/app-i18n/index.ts";
import type { AppTranslator } from "../../shared/app-i18n/index.ts";
import { AUTHOR_NAME, AUTHOR_URL, REPOSITORY_URL } from "../../shared/brand.ts";
import { APP_VERSION, DEFAULTS } from "../../shared/constants.ts";
import { LOCALE_INFO, SUPPORTED_LOCALES } from "../../shared/i18n.ts";
import type { Locale } from "../../shared/i18n.ts";
import { detectFileCategory, detectMimeType } from "../../shared/mime.ts";
import { generateRandomSlug } from "../../shared/parse.ts";
import type { FileMetadata, UploadHistoryEntry } from "../../shared/types.ts";
import {
  createInitialUploadFormState,
  customSlugError,
  isPastCustomExpiry,
  resolveUploadFormValues,
  slugForUpload,
  validateUploadForm,
} from "../../shared/upload-form.ts";
import {
  buildPublicUrl,
  formatFileSize,
  generatePassphrase,
  isValidWorkerName,
} from "../../shared/upload-helpers.ts";
import { validateSettingsInput } from "../../shared/validation.ts";
import type { AppUploadResponse } from "../../shared/adapter.ts";
import { NATIVE_CATALOGS } from "./i18n.ts";
import { parseLaunchArgs } from "./launch-args.ts";
import { stageLocalFiles } from "./opened-files.ts";
import type {
  FileStatsView,
  HistoryItemView,
  HostEmit,
  HostMethod,
  HostRpc,
  ShareJobView,
  StagedFileView,
  UploadResultView,
} from "./protocol.ts";
import { QuickShareController } from "./quick-share.ts";
import type { ShareJob } from "./quick-share.ts";
import { syncShellIntegration } from "./shell-integration.ts";

type Handlers = {
  [M in HostMethod]: (
    params: Parameters<HostRpc[M]> extends [infer P] ? P : Record<string, never>,
  ) => ReturnType<HostRpc[M]> | Promise<ReturnType<HostRpc[M]>>;
};

export interface HostOptions {
  service: CfDropCoreService;
  emit: HostEmit;
  /** Where the record of installed file manager entries is kept. */
  stateDir: string;
  homeDir: string;
  platform?: NodeJS.Platform;
  shareBatchDelayMs?: number;
}

/** A history entry or hosted file, before it is formatted for a language. */
interface HistoryRecord {
  key: string;
  slug: string;
  fileName: string;
  contentType: string;
  workerName?: string;
  storage: string;
  publicUrl: string;
  canOpenUrl: boolean;
  size: number;
  timestamp: string;
  expiresAt?: string;
  passwordProtected: boolean;
  trackingEnabled: boolean;
}

const messagesFor = (locale: Locale) => ({ ...getAppMessages(locale), ...NATIVE_CATALOGS[locale] });

const stagedView = (file: StagedUploadFile): StagedFileView => ({
  id: file.id,
  path: file.localPath ?? "",
  fileName: file.fileName,
  size: file.size,
  sizeLabel: formatFileSize(file.size),
  typeLabel: file.contentType.split(";")[0] ?? file.contentType,
  category: detectFileCategory(file.contentType, file.fileName),
  isEmpty: file.size === 0,
  openedFromOs: Boolean(file.openedFromOs),
});

function markdownLink(fileName: string, contentType: string, url: string): string {
  const safeName = fileName.replace(/[[\]]/g, "");
  const isImage = detectFileCategory(contentType, fileName) === "image";
  return `${isImage ? "!" : ""}[${safeName}](${url})`;
}

const resultView = (res: AppUploadResponse): UploadResultView => ({
  slug: res.metadata.slug,
  fileName: res.metadata.fileName,
  sizeLabel: formatFileSize(res.metadata.size),
  category: detectFileCategory(res.metadata.contentType, res.metadata.fileName),
  storageLabel: res.storageBackend.toUpperCase(),
  publicUrl: res.publicUrl,
  markdown: markdownLink(res.metadata.fileName, res.metadata.contentType, res.publicUrl),
  passwordProtected: Boolean(res.metadata.passwordHash),
  trackingEnabled: res.metadata.trackingEnabled,
  r2FallbackUsed: res.r2FallbackUsed,
});

const recentRecord = (item: UploadHistoryEntry): HistoryRecord => ({
  key: item.id,
  slug: item.slug,
  fileName: item.fileName,
  contentType: item.contentType,
  workerName: item.workerName,
  storage: item.storageBackend,
  publicUrl: item.publicUrl,
  canOpenUrl: true,
  size: item.size,
  timestamp: item.uploadedAt,
  expiresAt: item.expiresAt,
  passwordProtected: item.passwordProtected,
  trackingEnabled: item.trackingEnabled,
});

const remoteRecord = (meta: FileMetadata, baseUrl: string): HistoryRecord => ({
  key: meta.slug,
  slug: meta.slug,
  fileName: meta.fileName,
  contentType: meta.contentType,
  storage: meta.storage ?? "r2",
  publicUrl: baseUrl ? buildPublicUrl(baseUrl, meta.slug) : meta.slug,
  canOpenUrl: Boolean(baseUrl),
  size: meta.size,
  timestamp: meta.createdAt,
  expiresAt: meta.expiresAt,
  passwordProtected: Boolean(meta.passwordHash),
  trackingEnabled: meta.trackingEnabled,
});

const formatDate = (iso: string, locale: Locale): string => new Date(iso).toLocaleString(locale);

function historyView(record: HistoryRecord, locale: Locale, t: AppTranslator): HistoryItemView {
  return {
    key: record.key,
    slug: record.slug,
    fileName: record.fileName,
    category: detectFileCategory(record.contentType, record.fileName),
    ...(record.workerName ? { workerName: record.workerName } : {}),
    storageLabel: record.storage.toUpperCase(),
    publicUrl: record.publicUrl,
    canOpenUrl: record.canOpenUrl,
    sizeLabel: formatFileSize(record.size),
    dateLabel: formatDate(record.timestamp, locale),
    ...(record.expiresAt
      ? { expiresLabel: t("history.expiresAt", { date: formatDate(record.expiresAt, locale) }) }
      : {}),
    expired: record.expiresAt ? Date.parse(record.expiresAt) <= Date.now() : false,
    passwordProtected: record.passwordProtected,
    trackingEnabled: record.trackingEnabled,
  };
}

const shareJobView = (job: ShareJob): ShareJobView => ({
  ...job,
  sizeLabel: formatFileSize(job.size),
  category: detectFileCategory(detectMimeType(job.fileName), job.fileName),
});

export class NativeHost {
  private readonly handlers: Handlers;
  private readonly service: CfDropCoreService;
  private remote: { files: FileMetadata[]; baseUrl: string } | null = null;

  constructor(options: HostOptions) {
    this.service = options.service;
    this.handlers = this.createHandlers(options);
  }

  /** Runs one method. Rejects with the original error so the caller can report its message. */
  async call(method: unknown, params: unknown): Promise<unknown> {
    if (typeof method !== "string" || !Object.hasOwn(this.handlers, method)) {
      throw new Error(`Unknown method: ${String(method)}`);
    }
    const handler = this.handlers[method as HostMethod] as (params: unknown) => unknown;
    return handler(params ?? {});
  }

  private async language(): Promise<Locale> {
    return (await this.service.getSafeConfig()).language;
  }

  private createHandlers({
    service,
    emit,
    stateDir,
    homeDir,
    platform = process.platform,
    shareBatchDelayMs,
  }: HostOptions): Handlers {
    const quickShare: QuickShareController = new QuickShareController(
      {
        stageFiles: (paths, cwd) => stageLocalFiles(paths, true, cwd),
        isSignedIn: async () => (await service.getSafeConfig()).hasCredentials,
        upload: (file) =>
          service.uploadLocalPath({
            filePath: file.localPath ?? "",
            fileName: file.fileName,
            contentType: file.contentType,
          }),
        showWindow: () => emit("shareJobs", { jobs: quickShare.getJobs().map(shareJobView), busy: true }),
        publish: (jobs) => emit("shareJobs", { jobs: jobs.map(shareJobView), busy: true }),
        copyToClipboard: () => undefined, // The app copies `shareFinished.clipboardText`.
        notify: async ({ succeeded, failed }) => {
          const t = createAppTranslator(await this.language().catch(() => null));
          const message =
            failed.length > 0
              ? {
                  title: t("share.notifyFailedTitle"),
                  body: t("share.notifyFailedBody", { count: failed.length }),
                }
              : {
                  title: t("share.notifyDoneTitle"),
                  body:
                    succeeded.length === 1
                      ? t("share.notifyDoneBody", { fileName: succeeded[0]?.fileName ?? "" })
                      : t("share.notifyDoneMultiBody", { count: succeeded.length }),
                };
          emit("shareFinished", {
            clipboardText: succeeded.map((job) => job.publicUrl).join("\n"),
            ...message,
            failed: failed.length > 0,
          });
        },
        onIdle: () => emit("shareJobs", { jobs: quickShare.getJobs().map(shareJobView), busy: false }),
      },
      { batchDelayMs: shareBatchDelayMs },
    );

    return {
      initialize: async () => {
        const config = await service.getSafeConfig();
        return {
          version: APP_VERSION,
          config,
          messages: messagesFor(config.language),
          locales: SUPPORTED_LOCALES.map((code) => ({ code, name: LOCALE_INFO[code].nativeName })),
          links: { authorName: AUTHOR_NAME, authorUrl: AUTHOR_URL, repositoryUrl: REPOSITORY_URL },
        };
      },
      getMessages: ({ language }) => messagesFor(language),

      getConfig: () => service.getSafeConfig(),
      updateSettings: (patch) => service.updateSettings(patch),
      validateSettings: (input) => validateSettingsInput(input),
      verifyConnection: () => service.verifyConnection(),
      listAccounts: () => service.listAccounts(),
      listWorkers: () => service.listWorkers(),

      loginWithBrowser: () => service.loginWithBrowserPkce(),
      startDeviceFlow: () => service.startDeviceFlow(),
      pollDeviceFlow: ({ sessionId }) => service.pollDeviceFlow(sessionId),
      cancelDeviceFlow: ({ sessionId }) => {
        service.cancelDeviceFlow(sessionId);
        return null;
      },
      logout: () => service.logout(),

      stageFiles: async ({ paths, openedFromOs = false, cwd }) =>
        (await stageLocalFiles(paths, openedFromOs, cwd)).map(stagedView),
      newUploadForm: async () => {
        const { workerName, defaultCache, defaultTrack } = await service.getSafeConfig();
        return createInitialUploadFormState({ workerName, defaultCache, defaultTrack });
      },
      randomSlug: () => generateRandomSlug(8),
      randomPassphrase: () => generatePassphrase(14),
      describeUpload: ({ form, discovery }) => {
        const worker = form.workerName.trim() || DEFAULTS.WORKER_NAME;
        const customDomain = discovery.customDomain?.replace(/\/+$/, "");
        const previewBase =
          customDomain || `https://${worker}.${discovery.subdomain || "<subdomain>"}.workers.dev`;
        return {
          endpointHost: customDomain
            ? customDomain.replace(/^https?:\/\//, "")
            : discovery.subdomain
              ? `${worker}.${discovery.subdomain}.workers.dev`
              : worker,
          previewBase: `${previewBase}/`,
          previewSlug:
            form.slugMode === "custom"
              ? form.customSlug.trim().replace(/^\/+/, "") || "<slug>"
              : form.autoSlugPreview,
          showCustomWorkerInput:
            form.customWorkerMode || !discovery.workers.includes(form.workerName),
          workerInvalid: form.workerName.trim().length > 0 && !isValidWorkerName(form.workerName),
          slugInvalid: customSlugError(form) !== null,
          expiresInvalid: isPastCustomExpiry(form),
        };
      },
      upload: async ({ taskId, files, form }) => {
        const invalid = validateUploadForm(form, files.length);
        if (invalid) {
          return { results: [], error: createAppTranslator(await this.language())(invalid) };
        }
        const { cacheValue, expiresValue, passwordValue } = resolveUploadFormValues(form);
        const results: UploadResultView[] = [];
        try {
          for (const file of files) {
            const response = await service.uploadLocalPath(
              {
                filePath: file.path,
                fileName: file.fileName,
                workerName: form.workerName.trim(),
                slug: slugForUpload(form, file.fileName, files.length),
                cache: cacheValue,
                expires: expiresValue,
                password: passwordValue,
                track: form.trackingEnabled,
              },
              (event) => emit("progress", { ...event, taskId }),
            );
            results.push(resultView(response));
          }
          return { results };
        } catch (err) {
          return { results, error: err instanceof Error ? err.message : String(err) };
        }
      },
      deployWorker: ({ taskId, workerName, rotateAuthSecret }) =>
        service.deployWorker({ workerName, rotateAuthSecret }, (event) =>
          emit("progress", { ...event, taskId }),
        ),

      queryHistory: async ({ source, query = "", filter = "all", refresh = false }) => {
        const [config, history] = await Promise.all([
          service.getSafeConfig(),
          service.getUploadHistory(),
        ]);
        let records: HistoryRecord[];
        if (source === "recent") {
          records = history.map(recentRecord);
        } else {
          if (!config.hasCredentials) this.remote = null;
          else if (refresh || !this.remote) {
            const { files, workerBaseUrl } = await service.listHostedFiles(config.workerName);
            this.remote = { files, baseUrl: workerBaseUrl };
          }
          const { files, baseUrl } = this.remote ?? { files: [], baseUrl: "" };
          records = files.map((meta) => remoteRecord(meta, baseUrl));
        }

        const needle = query.trim().toLowerCase();
        const matches = records.filter((record) => {
          if (filter === "protected" && !record.passwordProtected) return false;
          if (filter === "tracked" && !record.trackingEnabled) return false;
          return (
            !needle ||
            [record.fileName, record.slug, record.workerName ?? ""].some((text) =>
              text.toLowerCase().includes(needle),
            )
          );
        });
        const t = createAppTranslator(config.language);
        return {
          items: matches.map((record) => historyView(record, config.language, t)),
          total: records.length,
          recentCount: history.length,
          metrics: {
            files: records.length,
            volumeLabel: formatFileSize(records.reduce((sum, record) => sum + record.size, 0)),
            protected: records.filter((record) => record.passwordProtected).length,
            tracked: records.filter((record) => record.trackingEnabled).length,
          },
        };
      },
      clearHistory: async () => {
        await service.clearUploadHistory();
        return null;
      },
      getFileStats: async ({ slug }): Promise<FileStatsView | null> => {
        const [stats, locale] = await Promise.all([service.getFileStats(slug), this.language()]);
        if (!stats) return null;
        const countries = Object.entries(stats.countries).sort((a, b) => b[1] - a[1]);
        const top = countries[0]?.[1] || 1;
        return {
          totalViews: stats.totalViews,
          lastAccessLabel: formatDate(stats.lastAccessedAt, locale),
          countries: countries
            .slice(0, 8)
            .map(([code, count]) => ({ code, count, share: count / top })),
          recent: stats.recent.slice(0, 10).map((event) => ({
            country: event.country,
            dateLabel: formatDate(event.accessedAt, locale),
            detail: event.referer || event.userAgent || "-",
          })),
        };
      },
      deleteHostedFile: async ({ slug }) => {
        await service.deleteHostedFile(slug);
        if (this.remote) {
          this.remote.files = this.remote.files.filter((file) => file.slug !== slug);
        }
        return null;
      },

      parseLaunchArgs: ({ args }) => parseLaunchArgs(args),
      share: ({ paths, cwd }) => {
        quickShare.enqueue(paths, cwd);
        return null;
      },
      syncShellIntegration: async ({ executablePath, appBundlePath }) => {
        const t = createAppTranslator(await this.language());
        return syncShellIntegration(
          { platform, homeDir, executablePath, appBundlePath },
          { share: t("integration.share"), open: t("integration.open") },
          join(stateDir, "shell-integration.json"),
        );
      },
    };
  }
}

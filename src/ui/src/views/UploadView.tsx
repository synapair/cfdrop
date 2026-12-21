import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULTS,
  generateRandomSlug,
  isValidWorkerName,
  normalizeSlug,
  slugifyFileName,
} from "../../../shared/index.ts";
import type {
  AppUploadResponse,
  CfDropAdapter,
  ProgressEvent,
  SafeConfigSnapshot,
  StagedUploadFile,
  WorkerDiscoveryResult,
} from "../../../shared/index.ts";
import { Dropzone } from "../components/Dropzone.tsx";
import { CloseIcon, CloudUploadIcon, GlobeIcon } from "../components/Icons.tsx";
import {
  Badge,
  Banner,
  BannerText,
  Button,
  Card,
  Hint,
  Kbd,
  PageHeader,
} from "../components/ui/index.ts";
import { shortcutLabel } from "../lib/platform.ts";
import { ProgressStepper } from "../components/ProgressStepper.tsx";
import {
  UploadOptionsForm,
  createInitialUploadFormState,
  resolveUploadFormValues,
} from "../components/UploadOptionsForm.tsx";
import type { UploadFormState } from "../components/UploadOptionsForm.tsx";
import { UploadResultCard } from "../components/UploadResultCard.tsx";
import { useI18n } from "../context/I18nContext.tsx";
import { useToast } from "../context/ToastContext.tsx";

export function UploadView({
  adapter,
  config,
  workerDiscovery,
  loadingWorkers,
  onRefreshWorkers,
  stagedFiles,
  onAddFiles,
  onRemoveFile,
  onClearFiles,
  openWithNoticeCount,
  onDismissOpenWithNotice,
  onUploadCompleted,
  onStartOAuthPkce,
  onStartDeviceFlow,
  authBusy,
}: {
  adapter: CfDropAdapter;
  config: SafeConfigSnapshot;
  workerDiscovery: WorkerDiscoveryResult;
  loadingWorkers: boolean;
  onRefreshWorkers: () => void;
  stagedFiles: StagedUploadFile[];
  onAddFiles: (files: StagedUploadFile[]) => void;
  onRemoveFile: (id: string) => void;
  onClearFiles: () => void;
  openWithNoticeCount: number;
  onDismissOpenWithNotice: () => void;
  onUploadCompleted: (results: AppUploadResponse[]) => void;
  onStartOAuthPkce: () => void;
  onStartDeviceFlow: () => void;
  authBusy: boolean;
}) {
  const { t } = useI18n();
  const { pushToast } = useToast();

  const [form, setForm] = useState<UploadFormState>(() =>
    createInitialUploadFormState({
      workerName: config.workerName,
      defaultCache: config.defaultCache,
      defaultTrack: config.defaultTrack,
    }),
  );
  const [uploading, setUploading] = useState(false);
  const [progressEvents, setProgressEvents] = useState<ProgressEvent[]>([]);
  const [results, setResults] = useState<AppUploadResponse[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setForm((prev) => {
      if (prev.customWorkerMode) return prev;
      return {
        ...prev,
        workerName: prev.workerName || config.workerName,
      };
    });
  }, [config.workerName]);

  const patchForm = (patch: Partial<UploadFormState>) => {
    setForm((prev) => ({ ...prev, ...patch }));
  };

  const handleCopy = async (text: string) => {
    try {
      await adapter.copyText(text);
      pushToast(t("common.copied"), "success");
    } catch {
      pushToast(t("common.copyFailed"), "error");
    }
  };

  const activeEndpointHost = useMemo(() => {
    if (workerDiscovery.customDomain) {
      return workerDiscovery.customDomain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    }
    if (workerDiscovery.subdomain) {
      return `${form.workerName.trim() || DEFAULTS.WORKER_NAME}.${workerDiscovery.subdomain}.workers.dev`;
    }
    return form.workerName.trim() || DEFAULTS.WORKER_NAME;
  }, [workerDiscovery.customDomain, workerDiscovery.subdomain, form.workerName]);

  const validateBeforeUpload = (): string | null => {
    if (stagedFiles.length === 0) return t("upload.noFileSelected");
    if (!isValidWorkerName(form.workerName)) return t("field.worker.invalid");
    if (form.slugMode === "custom" && form.customSlug.trim()) {
      try {
        normalizeSlug(form.customSlug);
      } catch {
        return t("field.slug.invalid");
      }
    }
    if (form.expirationPreset === "custom") {
      const ms = Date.parse(form.customExpiresLocal);
      if (!form.customExpiresLocal || Number.isNaN(ms) || ms <= Date.now()) {
        return t("field.expires.invalidFuture");
      }
    }
    if (form.passwordEnabled && !form.password.trim()) {
      return t("field.password.required");
    }
    return null;
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setErrorMsg(null);

    const validationError = validateBeforeUpload();
    if (validationError) {
      setErrorMsg(validationError);
      pushToast(validationError, "warning");
      return;
    }

    const resolved = resolveUploadFormValues(form);
    setUploading(true);
    setResults([]);
    setProgressEvents([]);

    const uploadedResults: AppUploadResponse[] = [];
    try {
      for (let i = 0; i < stagedFiles.length; i++) {
        const file = stagedFiles[i]!;
        let fileSlug: string | undefined;
        if (stagedFiles.length === 1) {
          fileSlug = resolved.slugValue;
        } else if (form.slugMode === "custom" && form.customSlug.trim()) {
          const prefix = normalizeSlug(form.customSlug);
          fileSlug = `${prefix}/${slugifyFileName(file.fileName)}`;
        } else {
          fileSlug = generateRandomSlug(8);
        }

        const response = await adapter.uploadFile(
          {
            file,
            workerName: form.workerName.trim(),
            slug: fileSlug,
            cache: resolved.cacheValue,
            expires: resolved.expiresValue,
            password: resolved.passwordValue,
            track: form.trackingEnabled,
          },
          (event) => {
            setProgressEvents((prev) => [...prev, event]);
          },
        );
        uploadedResults.push(response);
      }

      setResults(uploadedResults);
      onUploadCompleted(uploadedResults);
      onDismissOpenWithNotice();
      patchForm({ autoSlugPreview: generateRandomSlug(8) });
      pushToast(t("upload.successTitle"), "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      pushToast(msg, "error", 5000);
    } finally {
      setUploading(false);
    }
  };

  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (
        (ev.metaKey || ev.ctrlKey) &&
        ev.key === "Enter" &&
        !uploading &&
        config.hasCredentials &&
        stagedFiles.length > 0
      ) {
        ev.preventDefault();
        formRef.current?.requestSubmit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [uploading, config.hasCredentials, stagedFiles.length]);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("upload.title")}
        subtitle={t("upload.subtitle")}
        actions={
          config.hasCredentials ? (
            <Badge mono tone="neutral">
              <GlobeIcon size={12} />
              <span>{activeEndpointHost}</span>
            </Badge>
          ) : undefined
        }
      />

      {!config.hasCredentials && (
        <Banner tone="warning">
          <BannerText
            title={t("auth.connectPromptTitle")}
            description={t("auth.connectPromptDesc")}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" loading={authBusy} onClick={onStartOAuthPkce}>
              {t("auth.signInOAuth")}
            </Button>
            <Button variant="secondary" size="sm" disabled={authBusy} onClick={onStartDeviceFlow}>
              {t("auth.signInDevice")}
            </Button>
          </div>
        </Banner>
      )}

      {openWithNoticeCount > 0 && stagedFiles.length > 0 && (
        <Banner tone="accent">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">{t("openWith.badge")}</Badge>
            <span>
              {openWithNoticeCount === 1
                ? t("openWith.bannerSingle", { fileName: stagedFiles[0]!.fileName })
                : t("openWith.bannerMulti", { count: openWithNoticeCount })}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onDismissOpenWithNotice}
            aria-label={t("common.close")}
          >
            <CloseIcon size={14} />
          </Button>
        </Banner>
      )}

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.96fr)]"
      >
        {/* Start column: file dropzone, progress, and results */}
        <div className="flex flex-col gap-4">
          <Card>
            <Dropzone
              files={stagedFiles}
              onAddFiles={(incoming) => {
                setResults([]);
                setErrorMsg(null);
                onAddFiles(incoming);
              }}
              onRemoveFile={onRemoveFile}
              onClear={() => {
                onClearFiles();
                onDismissOpenWithNotice();
              }}
              onPickNativeFiles={
                adapter.pickLocalFiles ? () => adapter.pickLocalFiles!() : undefined
              }
              disabled={uploading}
            />
          </Card>

          {errorMsg && (
            <Banner tone="danger" role="alert">
              <span>{errorMsg}</span>
            </Banner>
          )}

          {uploading && progressEvents.length > 0 && <ProgressStepper events={progressEvents} />}

          <UploadResultCard
            results={results}
            onCopy={handleCopy}
            onOpenExternal={(url) => void adapter.openExternalUrl(url)}
            onReset={() => {
              setResults([]);
              setProgressEvents([]);
              onClearFiles();
            }}
          />
        </div>

        {/* End column: grouped delivery options and the primary action */}
        <Card>
          <div className="flex flex-col gap-5">
            <UploadOptionsForm
              state={form}
              onChange={patchForm}
              workerDiscovery={workerDiscovery}
              loadingWorkers={loadingWorkers}
              onRefreshWorkers={onRefreshWorkers}
              stagedFileCount={stagedFiles.length}
              disabled={uploading}
            />
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={uploading}
              disabled={!config.hasCredentials || stagedFiles.length === 0}
              aria-describedby="cf-upload-hint"
            >
              <CloudUploadIcon size={18} />
              <span>
                {uploading
                  ? t("upload.uploading")
                  : stagedFiles.length > 1
                    ? t("upload.submitMulti", { count: stagedFiles.length })
                    : t("upload.submitSingle")}
              </span>
              {!uploading && <Kbd>{shortcutLabel("\u21b5", "Enter")}</Kbd>}
            </Button>
            {/* Say why the button is disabled instead of leaving users guessing. */}
            {!uploading && (!config.hasCredentials || stagedFiles.length === 0) && (
              <Hint id="cf-upload-hint" className="text-center">
                {!config.hasCredentials ? t("upload.signInHint") : t("upload.noFileSelected")}
              </Hint>
            )}
          </div>
        </Card>
      </form>
    </div>
  );
}

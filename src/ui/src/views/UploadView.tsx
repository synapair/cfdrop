import React, { useEffect, useState } from "react";
import {
  formatFileSize,
  generateRandomSlug,
  isValidWorkerName,
  normalizeSlug,
} from "../../../../src/shared/index.ts";
import type {
  AppUploadResponse,
  CfDropAdapter,
  ProgressEvent,
  SafeConfigSnapshot,
  StagedUploadFile,
  WorkerDiscoveryResult,
} from "../../../../src/shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { useToast } from "../context/ToastContext.tsx";
import { Dropzone } from "../components/Dropzone.tsx";
import { CheckIcon, CloudUploadIcon, CopyIcon, ExternalLinkIcon, LockIcon } from "../components/Icons.tsx";
import { Badge, Button, Card } from "../components/Primitives.tsx";
import { ProgressStepper } from "../components/ProgressStepper.tsx";
import {
  UploadOptionsForm,
  createInitialUploadFormState,
  resolveUploadFormValues,
} from "../components/UploadOptionsForm.tsx";
import type { UploadFormState } from "../components/UploadOptionsForm.tsx";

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
    setForm((prev) => ({
      ...prev,
      workerName: prev.workerName || config.workerName,
    }));
  }, [config.workerName]);

  const patchForm = (patch: Partial<UploadFormState>) => {
    setForm((prev) => ({ ...prev, ...patch }));
  };

  const handleCopy = async (url: string) => {
    try {
      await adapter.copyText(url);
      pushToast(t("common.copied"), "success");
    } catch {
      pushToast(t("common.copyFailed"), "error");
    }
  };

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
          fileSlug = `${prefix}/${file.fileName}`;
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

  const formRef = React.useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key === "Enter" && !uploading && config.hasCredentials && stagedFiles.length > 0) {
        ev.preventDefault();
        formRef.current?.requestSubmit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [uploading, config.hasCredentials, stagedFiles.length]);

  return (
    <div className="cf-stack">
      <div className="cf-page-header">
        <h1 className="cf-page-title">{t("upload.title")}</h1>
      </div>

      {!config.hasCredentials && (
        <div className="cf-banner cf-banner-warning">
          <div>
            <div style={{ fontWeight: 600 }}>{t("auth.connectPromptTitle")}</div>
            <div style={{ color: "var(--cf-text-secondary)", marginTop: 2 }}>
              {t("auth.connectPromptDesc")}
            </div>
          </div>
          <div className="cf-row">
            <Button variant="primary" size="sm" loading={authBusy} onClick={onStartOAuthPkce}>
              {t("auth.signInOAuth")}
            </Button>
            <Button variant="secondary" size="sm" disabled={authBusy} onClick={onStartDeviceFlow}>
              {t("auth.signInDevice")}
            </Button>
          </div>
        </div>
      )}

      {openWithNoticeCount > 0 && stagedFiles.length > 0 && (
        <div className="cf-banner cf-banner-accent">
          <div className="cf-row">
            <Badge tone="accent">{t("openWith.badge")}</Badge>
            <span>
              {openWithNoticeCount === 1
                ? t("openWith.bannerSingle", { fileName: stagedFiles[0]!.fileName })
                : t("openWith.bannerMulti", { count: openWithNoticeCount })}
            </span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onDismissOpenWithNotice}
            aria-label={t("common.close")}
          >
            ×
          </Button>
        </div>
      )}

      <form ref={formRef} onSubmit={handleSubmit} className="cf-upload-grid">
        {/* Left Column: File Dropzone, Progress & Results */}
        <div className="cf-stack">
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
              onPickNativeFiles={adapter.pickLocalFiles ? () => adapter.pickLocalFiles!() : undefined}
              disabled={uploading}
            />
          </Card>

          {errorMsg && (
            <div className="cf-banner cf-banner-danger" role="alert">
              <span>{errorMsg}</span>
            </div>
          )}

          {uploading && progressEvents.length > 0 && <ProgressStepper events={progressEvents} />}

          {results.length > 0 && (
            <Card
              title={
                <>
                  <span style={{ color: "var(--cf-success)", display: "flex" }}>
                    <CheckIcon size={18} />
                  </span>
                  {t("upload.successTitle")}
                </>
              }
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setResults([]);
                    setProgressEvents([]);
                    onClearFiles();
                  }}
                >
                  {t("upload.uploadAnother")}
                </Button>
              }
            >
              <div className="cf-stack">
                {results.map((res) => (
                  <div key={res.metadata.slug} className="cf-result-item">
                    <div className="cf-row-between">
                      <div style={{ fontWeight: 600 }}>
                        {res.metadata.fileName}{" "}
                        <span style={{ color: "var(--cf-text-muted)", fontWeight: 400 }}>
                          ({formatFileSize(res.metadata.size)})
                        </span>
                      </div>
                      <div className="cf-row">
                        {res.metadata.passwordHash && (
                          <Badge tone="warning">
                            <LockIcon size={11} />
                            {t("history.protectedBadge")}
                          </Badge>
                        )}
                        {res.metadata.trackingEnabled && (
                          <Badge tone="success">{t("history.trackedBadge")}</Badge>
                        )}
                      </div>
                    </div>

                    <div className="cf-url-preview">
                      <span>{res.publicUrl}</span>
                    </div>

                    <div className="cf-row">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleCopy(res.publicUrl)}
                      >
                        <CopyIcon size={14} />
                        {t("upload.copyUrl")}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void adapter.openExternalUrl(res.publicUrl)}
                      >
                        <ExternalLinkIcon size={14} />
                        {t("upload.openUrl")}
                      </Button>
                    </div>

                    {res.r2FallbackUsed && (
                      <div className="cf-banner cf-banner-warning cf-banner-compact">
                        {t("upload.fallbackNotice")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>

        {/* Right Column: Delivery Options + Primary CTA */}
        <Card>
          <div className="cf-stack">
            <UploadOptionsForm
              state={form}
              onChange={patchForm}
              workerDiscovery={workerDiscovery}
              loadingWorkers={loadingWorkers}
              onRefreshWorkers={onRefreshWorkers}
              stagedFileCount={stagedFiles.length}
              disabled={uploading}
            />
            <div style={{ paddingTop: 6 }}>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={uploading}
                disabled={!config.hasCredentials || stagedFiles.length === 0}
              >
                <CloudUploadIcon size={18} />
                {uploading
                  ? t("upload.uploading")
                  : stagedFiles.length > 1
                    ? t("upload.submitMulti", { count: stagedFiles.length })
                    : t("upload.submitSingle")}
              </Button>
            </div>
          </div>
        </Card>
      </form>
    </div>
  );
}

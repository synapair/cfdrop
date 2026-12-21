import React, { useCallback, useEffect, useMemo, useState } from "react";
import { buildPublicUrl, formatFileSize } from "../../../shared/index.ts";
import type {
  CfDropAdapter,
  FileMetadata,
  SafeConfigSnapshot,
  StorageBackend,
  TrackerSummary,
  UploadHistoryEntry,
} from "../../../shared/index.ts";
import { CopyButton } from "../components/CopyButton.tsx";
import { FileVisual } from "../components/FileVisual.tsx";
import {
  BarChartIcon,
  CloseIcon,
  CloudUploadIcon,
  ExternalLinkIcon,
  HistoryIcon,
  LockIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon,
} from "../components/Icons.tsx";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  LoadingState,
  Modal,
  ModalActions,
  PageHeader,
  SegmentedControl,
} from "../components/ui/index.ts";
import { StatsModal } from "../components/StatsModal.tsx";
import { useI18n } from "../context/I18nContext.tsx";
import { useToast } from "../context/ToastContext.tsx";

interface NormalizedHistoryItem {
  key: string;
  slug: string;
  fileName: string;
  contentType: string;
  storageBackend?: StorageBackend;
  workerName?: string;
  publicUrl: string;
  canOpenUrl: boolean;
  size: number;
  timestamp: string;
  expiresAt?: string;
  passwordProtected: boolean;
  trackingEnabled: boolean;
}

type FilterMode = "all" | "protected" | "tracked";

function MetricTile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface px-[18px] py-4">
      <span className="text-[11.5px] font-bold tracking-[0.12em] text-faint-foreground uppercase">
        {label}
      </span>
      <span className="text-2xl font-extrabold tracking-[-0.03em] tabular-nums">{value}</span>
    </div>
  );
}

export function HistoryView({
  adapter,
  config,
  history,
  onHistoryUpdated,
  onNavigateUpload,
  onNavigateSettings,
}: {
  adapter: CfDropAdapter;
  config: SafeConfigSnapshot;
  history: UploadHistoryEntry[];
  onHistoryUpdated: () => Promise<void>;
  onNavigateUpload: () => void;
  onNavigateSettings: () => void;
}) {
  const { t, locale } = useI18n();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<"recent" | "remote">("recent");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [query, setQuery] = useState("");
  const [remoteFiles, setRemoteFiles] = useState<FileMetadata[]>([]);
  const [remoteBaseUrl, setRemoteBaseUrl] = useState("");
  const [loadingRemote, setLoadingRemote] = useState(false);

  const [statsSlug, setStatsSlug] = useState<string | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsData, setStatsData] = useState<TrackerSummary | null>(null);

  const [pendingDelete, setPendingDelete] = useState<{ slug: string; fileName: string } | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const loadRemote = useCallback(async () => {
    if (!config.hasCredentials) return;
    setLoadingRemote(true);
    try {
      const res = await adapter.listHostedFiles(config.workerName);
      setRemoteFiles(res.files);
      setRemoteBaseUrl(res.workerBaseUrl);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setLoadingRemote(false);
    }
  }, [adapter, config.hasCredentials, config.workerName, pushToast]);

  useEffect(() => {
    if (tab === "remote") {
      void loadRemote();
    }
  }, [tab, loadRemote]);

  const handleCopy = async (url: string) => {
    try {
      await adapter.copyText(url);
      pushToast(t("common.copied"), "success");
    } catch {
      pushToast(t("common.copyFailed"), "error");
    }
  };

  const handleOpenStats = async (slug: string) => {
    setStatsSlug(slug);
    setStatsLoading(true);
    setStatsData(null);
    try {
      const data = await adapter.getFileStats(slug);
      setStatsData(data);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setStatsLoading(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await adapter.deleteHostedFile(pendingDelete.slug);
      pushToast(t("history.deletedToast", { slug: pendingDelete.slug }), "success");
      setPendingDelete(null);
      await Promise.all([onHistoryUpdated(), tab === "remote" ? loadRemote() : Promise.resolve()]);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const baseItems = useMemo<NormalizedHistoryItem[]>(() => {
    if (tab === "recent") {
      return history.map((item) => ({
        key: item.id,
        slug: item.slug,
        fileName: item.fileName,
        contentType: item.contentType,
        storageBackend: item.storageBackend,
        workerName: item.workerName,
        publicUrl: item.publicUrl,
        canOpenUrl: true,
        size: item.size,
        timestamp: item.uploadedAt,
        expiresAt: item.expiresAt,
        passwordProtected: item.passwordProtected,
        trackingEnabled: item.trackingEnabled,
      }));
    }

    return remoteFiles.map((meta) => ({
      key: meta.slug,
      slug: meta.slug,
      fileName: meta.fileName,
      contentType: meta.contentType,
      storageBackend: meta.storage ?? "r2",
      publicUrl: remoteBaseUrl ? buildPublicUrl(remoteBaseUrl, meta.slug) : meta.slug,
      canOpenUrl: Boolean(remoteBaseUrl),
      size: meta.size,
      timestamp: meta.createdAt,
      expiresAt: meta.expiresAt,
      passwordProtected: Boolean(meta.passwordHash),
      trackingEnabled: meta.trackingEnabled,
    }));
  }, [tab, history, remoteFiles, remoteBaseUrl]);

  const metrics = useMemo(() => {
    let totalBytes = 0;
    let protectedCount = 0;
    let trackedCount = 0;
    for (const item of baseItems) {
      totalBytes += item.size;
      if (item.passwordProtected) protectedCount++;
      if (item.trackingEnabled) trackedCount++;
    }
    return {
      count: baseItems.length,
      totalBytes,
      protectedCount,
      trackedCount,
    };
  }, [baseItems]);

  const q = query.trim().toLowerCase();

  const items = useMemo<NormalizedHistoryItem[]>(() => {
    return baseItems.filter((item) => {
      if (filterMode === "protected" && !item.passwordProtected) return false;
      if (filterMode === "tracked" && !item.trackingEnabled) return false;
      if (!q) return true;
      return (
        item.fileName.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        (item.workerName ? item.workerName.toLowerCase().includes(q) : false)
      );
    });
  }, [baseItems, filterMode, q]);

  const now = Date.now();
  const showLoading = tab === "remote" && loadingRemote;
  const filtersActive = q !== "" || filterMode !== "all";
  const emptyMessage =
    tab === "remote" && !config.hasCredentials
      ? t("history.remoteSignedOut")
      : baseItems.length > 0 && filtersActive
        ? t("history.noMatches")
        : tab === "recent"
          ? t("history.emptyRecent")
          : t("history.emptyRemote");

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("history.title")}
        subtitle={t("history.subtitle")}
        actions={
          <>
            <SegmentedControl
              ariaLabel={t("history.title")}
              value={tab}
              onChange={setTab}
              options={[
                { value: "recent", label: `${t("history.tabRecent")} (${history.length})` },
                { value: "remote", label: t("history.tabRemote") },
              ]}
            />
            {tab === "recent" && history.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>
                {t("history.clearLocal")}
              </Button>
            )}
            {tab === "remote" && (
              <Button
                variant="secondary"
                size="sm"
                loading={loadingRemote}
                disabled={!config.hasCredentials}
                onClick={() => void loadRemote()}
              >
                <RefreshIcon size={14} />
                <span>{t("history.refresh")}</span>
              </Button>
            )}
          </>
        }
      />

      {baseItems.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <MetricTile label={t("history.metricFiles")} value={metrics.count} />
          <MetricTile
            label={t("history.metricVolume")}
            value={formatFileSize(metrics.totalBytes)}
          />
          <MetricTile label={t("history.metricProtected")} value={metrics.protectedCount} />
          <MetricTile label={t("history.metricTracked")} value={metrics.trackedCount} />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex min-w-[220px] flex-1 items-center">
          <span className="pointer-events-none absolute start-3 inline-flex text-faint-foreground">
            <SearchIcon size={15} />
          </span>
          <Input
            type="search"
            aria-label={t("history.searchLabel")}
            className="ps-9 pe-9"
            placeholder={t("history.searchPlaceholder")}
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("common.close")}
              className="absolute end-1.5 grid size-6 place-items-center rounded-md text-faint-foreground hover:bg-hover hover:text-foreground"
            >
              <CloseIcon size={13} />
            </button>
          )}
        </div>

        <SegmentedControl<FilterMode>
          ariaLabel={t("history.filterLabel")}
          value={filterMode}
          onChange={setFilterMode}
          options={[
            { value: "all", label: t("history.filterAll") },
            { value: "protected", label: t("history.protectedBadge") },
            { value: "tracked", label: t("history.trackedBadge") },
          ]}
        />
      </div>

      {showLoading ? (
        <Card>
          <LoadingState label={t("common.loading")} />
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<HistoryIcon size={24} />}
            message={emptyMessage}
            action={
              baseItems.length > 0 && filtersActive ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setQuery("");
                    setFilterMode("all");
                  }}
                >
                  {t("history.clearFilters")}
                </Button>
              ) : tab === "remote" && !config.hasCredentials ? (
                <Button variant="primary" size="sm" onClick={onNavigateSettings}>
                  <span>{t("history.goToSettings")}</span>
                </Button>
              ) : baseItems.length === 0 ? (
                <Button variant="primary" size="sm" onClick={onNavigateUpload}>
                  <CloudUploadIcon size={15} />
                  <span>{t("history.goToUpload")}</span>
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-2.5">
          {items.map((item) => {
            const expired = item.expiresAt ? Date.parse(item.expiresAt) <= now : false;
            return (
              <div
                key={item.key}
                className="flex flex-col items-stretch justify-between gap-3.5 rounded-xl border border-border bg-surface px-[18px] py-4 transition-colors hover:border-input md:flex-row md:items-center"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <FileVisual fileName={item.fileName} contentType={item.contentType} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[13.5px] font-semibold">{item.fileName}</span>
                      {item.workerName && <Badge mono>{item.workerName}</Badge>}
                      {item.storageBackend && (
                        <Badge mono>{item.storageBackend.toUpperCase()}</Badge>
                      )}
                      {item.passwordProtected && (
                        <Badge tone="warning">
                          <LockIcon size={11} />
                          <span>{t("history.protectedBadge")}</span>
                        </Badge>
                      )}
                      {item.trackingEnabled && (
                        <Badge tone="success">{t("history.trackedBadge")}</Badge>
                      )}
                      {expired && <Badge tone="danger">{t("history.expiredBadge")}</Badge>}
                    </div>
                    <div
                      className="mt-1 truncate font-mono text-xs text-muted-foreground"
                      title={item.publicUrl}
                    >
                      {item.publicUrl}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span>{formatFileSize(item.size)}</span>
                      <span>·</span>
                      <span>{new Date(item.timestamp).toLocaleString(locale)}</span>
                      {item.expiresAt && (
                        <>
                          <span>·</span>
                          <span>
                            {t("history.expiresAt", {
                              date: new Date(item.expiresAt).toLocaleString(locale),
                            })}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <CopyButton
                    text={item.publicUrl}
                    label={t("upload.copyUrl")}
                    ariaLabel={`${t("upload.copyUrl")}: ${item.fileName}`}
                    onCopy={handleCopy}
                    variant="primary"
                  />
                  {item.canOpenUrl && (
                    <Button
                      variant="secondary"
                      size="icon"
                      onClick={() => void adapter.openExternalUrl(item.publicUrl)}
                      aria-label={`${t("upload.openUrl")}: ${item.fileName}`}
                      title={t("upload.openUrl")}
                    >
                      <ExternalLinkIcon size={14} />
                    </Button>
                  )}
                  {item.trackingEnabled && config.hasCredentials && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleOpenStats(item.slug)}
                    >
                      <BarChartIcon size={14} />
                      <span>{t("history.stats")}</span>
                    </Button>
                  )}
                  {config.hasCredentials && (
                    <Button
                      variant="danger"
                      size="icon"
                      onClick={() => setPendingDelete({ slug: item.slug, fileName: item.fileName })}
                      aria-label={`${t("history.delete")}: ${item.fileName}`}
                      title={t("history.delete")}
                    >
                      <TrashIcon size={14} />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <StatsModal
        slug={statsSlug}
        loading={statsLoading}
        stats={statsData}
        onClose={() => setStatsSlug(null)}
      />

      <Modal
        open={Boolean(pendingDelete)}
        title={t("history.deleteTitle")}
        onClose={() => {
          if (!deleting) setPendingDelete(null);
        }}
      >
        {pendingDelete && (
          <>
            <p className="text-[15px] text-muted-foreground">
              {t("history.deleteConfirm", {
                fileName: pendingDelete.fileName,
                slug: pendingDelete.slug,
              })}
            </p>
            <ModalActions>
              <Button
                variant="ghost"
                size="sm"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={deleting}
                onClick={() => void confirmDelete()}
              >
                {t("history.delete")}
              </Button>
            </ModalActions>
          </>
        )}
      </Modal>
      <Modal
        open={confirmClear}
        title={t("history.clearTitle")}
        onClose={() => setConfirmClear(false)}
      >
        <p className="text-[15px] text-muted-foreground">
          {t("history.clearConfirm", { count: history.length })}
        </p>
        <ModalActions>
          <Button variant="ghost" size="sm" onClick={() => setConfirmClear(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={async () => {
              setConfirmClear(false);
              await adapter.clearUploadHistory();
              await onHistoryUpdated();
              pushToast(t("history.clearedToast"), "success");
            }}
          >
            {t("history.clearLocal")}
          </Button>
        </ModalActions>
      </Modal>
    </div>
  );
}

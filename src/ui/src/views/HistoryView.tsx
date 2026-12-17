import React, { useCallback, useEffect, useMemo, useState } from "react";
import { buildPublicUrl, formatFileSize } from "../../../../src/shared/index.ts";
import type {
  CfDropAdapter,
  FileMetadata,
  SafeConfigSnapshot,
  TrackerSummary,
  UploadHistoryEntry,
} from "../../../../src/shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { useToast } from "../context/ToastContext.tsx";
import {
  BarChartIcon,
  CopyIcon,
  ExternalLinkIcon,
  LockIcon,
  RefreshIcon,
  TrashIcon,
} from "../components/Icons.tsx";
import { Badge, Button, Card, Modal, SegmentedControl } from "../components/Primitives.tsx";
import { StatsModal } from "../components/StatsModal.tsx";

interface NormalizedHistoryItem {
  key: string;
  slug: string;
  fileName: string;
  workerName?: string;
  publicUrl: string;
  canOpenUrl: boolean;
  size: number;
  timestamp: string;
  expiresAt?: string;
  passwordProtected: boolean;
  trackingEnabled: boolean;
}

export function HistoryView({
  adapter,
  config,
  history,
  onHistoryUpdated,
}: {
  adapter: CfDropAdapter;
  config: SafeConfigSnapshot;
  history: UploadHistoryEntry[];
  onHistoryUpdated: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<"recent" | "remote">("recent");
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
      await Promise.all([
        onHistoryUpdated(),
        tab === "remote" ? loadRemote() : Promise.resolve(),
      ]);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setDeleting(false);
    }
  };

  const q = query.trim().toLowerCase();

  const items = useMemo<NormalizedHistoryItem[]>(() => {
    if (tab === "recent") {
      const list = !q
        ? history
        : history.filter(
            (item) =>
              item.fileName.toLowerCase().includes(q) ||
              item.slug.toLowerCase().includes(q) ||
              item.workerName.toLowerCase().includes(q),
          );
      return list.map((item) => ({
        key: item.id,
        slug: item.slug,
        fileName: item.fileName,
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

    const list = !q
      ? remoteFiles
      : remoteFiles.filter(
          (item) =>
            item.fileName.toLowerCase().includes(q) || item.slug.toLowerCase().includes(q),
        );
    return list.map((meta) => ({
      key: meta.slug,
      slug: meta.slug,
      fileName: meta.fileName,
      publicUrl: remoteBaseUrl ? buildPublicUrl(remoteBaseUrl, meta.slug) : meta.slug,
      canOpenUrl: Boolean(remoteBaseUrl),
      size: meta.size,
      timestamp: meta.createdAt,
      expiresAt: meta.expiresAt,
      passwordProtected: Boolean(meta.passwordHash),
      trackingEnabled: meta.trackingEnabled,
    }));
  }, [tab, q, history, remoteFiles, remoteBaseUrl]);

  const now = Date.now();
  const showLoading = tab === "remote" && loadingRemote;
  const emptyMessage = tab === "recent" ? t("history.emptyRecent") : t("history.emptyRemote");

  return (
    <div className="cf-stack">
      <div className="cf-page-header">
        <h1 className="cf-page-title">{t("history.title")}</h1>
        <div className="cf-row">
          <SegmentedControl
            value={tab}
            onChange={setTab}
            options={[
              { value: "recent", label: `${t("history.tabRecent")} (${history.length})` },
              { value: "remote", label: t("history.tabRemote") },
            ]}
          />
          {tab === "recent" && history.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                await adapter.clearUploadHistory();
                await onHistoryUpdated();
              }}
            >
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
              {t("history.refresh")}
            </Button>
          )}
        </div>
      </div>

      <input
        type="search"
        className="cf-input"
        placeholder={t("history.searchPlaceholder")}
        value={query}
        onChange={(ev) => setQuery(ev.target.value)}
      />

      {showLoading ? (
        <Card>
          <div className="cf-row cf-empty-state" style={{ justifyContent: "center" }}>
            <span className="cf-spinner" />
            <span>{t("common.loading")}</span>
          </div>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <p className="cf-hint cf-empty-state">{emptyMessage}</p>
        </Card>
      ) : (
        <div className="cf-history-list">
          {items.map((item) => {
            const expired = item.expiresAt ? Date.parse(item.expiresAt) <= now : false;
            return (
              <div key={item.key} className="cf-history-row">
                <div className="cf-file-meta">
                  <div className="cf-row" style={{ gap: 8 }}>
                    <span className="cf-file-name">{item.fileName}</span>
                    {item.workerName && <Badge>{item.workerName}</Badge>}
                    {item.passwordProtected && (
                      <Badge tone="warning">
                        <LockIcon size={11} />
                        {t("history.protectedBadge")}
                      </Badge>
                    )}
                    {item.trackingEnabled && (
                      <Badge tone="success">{t("history.trackedBadge")}</Badge>
                    )}
                    {expired && <Badge tone="danger">{t("history.expiredBadge")}</Badge>}
                  </div>
                  <div
                    className="cf-file-sub"
                    style={{ marginTop: 4, fontFamily: "var(--cf-font-mono)", fontSize: 12 }}
                  >
                    <span>{item.publicUrl}</span>
                  </div>
                  <div className="cf-file-sub" style={{ marginTop: 4 }}>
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

                <div className="cf-row">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void handleCopy(item.publicUrl)}
                  >
                    <CopyIcon size={14} />
                    {t("upload.copyUrl")}
                  </Button>
                  {item.canOpenUrl && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void adapter.openExternalUrl(item.publicUrl)}
                      aria-label={t("upload.openUrl")}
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
                      {t("history.stats")}
                    </Button>
                  )}
                  {config.hasCredentials && (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() =>
                        setPendingDelete({ slug: item.slug, fileName: item.fileName })
                      }
                      aria-label={t("history.delete")}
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
            <p className="cf-page-subtitle" style={{ margin: 0 }}>
              {t("history.deleteConfirm", {
                fileName: pendingDelete.fileName,
                slug: pendingDelete.slug,
              })}
            </p>
            <div className="cf-modal-actions">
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
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

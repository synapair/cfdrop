import React from "react";
import type { TrackerSummary } from "../../../../src/shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { Badge, Button, Modal } from "./Primitives.tsx";

export function StatsModal({
  slug,
  loading,
  stats,
  onClose,
}: {
  slug: string | null;
  loading: boolean;
  stats: TrackerSummary | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  if (!slug) return null;

  const countries = stats
    ? Object.entries(stats.countries).sort((a, b) => b[1] - a[1])
    : [];
  const maxCountryCount = countries[0]?.[1] ?? 1;

  return (
    <Modal open={true} title={t("history.statsTitle", { slug })} onClose={onClose}>
      {loading ? (
        <div className="cf-row" style={{ padding: "18px 0" }}>
          <span className="cf-spinner" />
          <span>{t("common.loading")}</span>
        </div>
      ) : !stats ? (
        <p className="cf-hint cf-empty-state">
          {t("history.statsEmpty")}
        </p>
      ) : (
        <div className="cf-stack">
          <div className="cf-row-between">
            <div>
              <div className="cf-hint">{t("history.statsTotalViews")}</div>
              <div style={{ fontSize: 24, fontWeight: 700 }}>{stats.totalViews}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="cf-hint">{t("history.statsLastAccess")}</div>
              <div style={{ fontSize: 13 }}>
                {new Date(stats.lastAccessedAt).toLocaleString(locale)}
              </div>
            </div>
          </div>

          {countries.length > 0 && (
            <div className="cf-stack" style={{ gap: 8 }}>
              <span className="cf-label">{t("history.statsCountries")}</span>
              {countries.slice(0, 8).map(([code, count]) => (
                <div key={code} className="cf-bar-row">
                  <Badge>{code}</Badge>
                  <div className="cf-bar-track">
                    <div
                      className="cf-bar-fill"
                      style={{ width: `${Math.max(6, (count / maxCountryCount) * 100)}%` }}
                    />
                  </div>
                  <span style={{ textAlign: "right", fontFamily: "var(--cf-font-mono)" }}>
                    {count}
                  </span>
                </div>
              ))}
            </div>
          )}

          {stats.recent.length > 0 && (
            <div className="cf-stack" style={{ gap: 6 }}>
              <span className="cf-label">{t("history.statsRecent")}</span>
              <div className="cf-stack cf-recent-list">
                {stats.recent.slice(0, 10).map((ev, idx) => (
                  <div
                    key={`${ev.accessedAt}-${idx}`}
                    className="cf-recent-row"
                  >
                    <span>
                      <Badge>{ev.country}</Badge>{" "}
                      {new Date(ev.accessedAt).toLocaleString(locale)}
                    </span>
                    <span className="cf-recent-meta">
                      {ev.referer || ev.userAgent || "-"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="cf-modal-actions">
        <Button variant="secondary" size="sm" onClick={onClose}>
          {t("common.close")}
        </Button>
      </div>
    </Modal>
  );
}

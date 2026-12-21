import React from "react";
import type { TrackerSummary } from "../../../shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { BarChartIcon } from "./Icons.tsx";
import {
  Badge,
  Button,
  EmptyState,
  Hint,
  Label,
  LoadingState,
  Modal,
  ModalActions,
} from "./ui/index.ts";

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

  const countries = stats ? Object.entries(stats.countries).sort((a, b) => b[1] - a[1]) : [];
  const maxCountryCount = countries[0]?.[1] ?? 1;

  return (
    <Modal open={true} title={t("history.statsTitle", { slug })} onClose={onClose}>
      {loading ? (
        <LoadingState label={t("common.loading")} />
      ) : !stats ? (
        <EmptyState icon={<BarChartIcon size={22} />} message={t("history.statsEmpty")} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <Hint>{t("history.statsTotalViews")}</Hint>
              <div className="text-[28px] font-extrabold tracking-[-0.03em] tabular-nums">
                {stats.totalViews}
              </div>
            </div>
            <div className="text-end">
              <Hint>{t("history.statsLastAccess")}</Hint>
              <div className="text-muted-foreground">
                {new Date(stats.lastAccessedAt).toLocaleString(locale)}
              </div>
            </div>
          </div>

          {countries.length > 0 && (
            <div className="flex flex-col gap-2">
              <Label>{t("history.statsCountries")}</Label>
              {countries.slice(0, 8).map(([code, count]) => (
                <div
                  key={code}
                  className="grid grid-cols-[46px_1fr_48px] items-center gap-2.5 text-[12.5px]"
                >
                  <Badge mono>{code}</Badge>
                  <div className="h-2 overflow-hidden rounded-full bg-hover">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.max(6, (count / maxCountryCount) * 100)}%` }}
                    />
                  </div>
                  <span className="text-end font-mono tabular-nums">{count}</span>
                </div>
              ))}
            </div>
          )}

          {stats.recent.length > 0 && (
            <div className="flex flex-col gap-2">
              <Label>{t("history.statsRecent")}</Label>
              <div className="flex max-h-[190px] flex-col gap-2 overflow-y-auto">
                {stats.recent.slice(0, 10).map((ev, idx) => (
                  <div
                    key={`${ev.accessedAt}-${idx}`}
                    className="flex items-center justify-between gap-3 rounded-[10px] bg-muted px-2.5 py-2 text-xs"
                  >
                    <span>
                      <Badge mono>{ev.country}</Badge>{" "}
                      {new Date(ev.accessedAt).toLocaleString(locale)}
                    </span>
                    <span className="max-w-[210px] truncate text-faint-foreground">
                      {ev.referer || ev.userAgent || "-"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <ModalActions>
        <Button variant="secondary" size="sm" onClick={onClose}>
          {t("common.close")}
        </Button>
      </ModalActions>
    </Modal>
  );
}

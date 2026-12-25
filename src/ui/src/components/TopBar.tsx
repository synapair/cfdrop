import React from "react";
import type { Locale, SafeConfigSnapshot } from "../../../shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { useTheme } from "../context/ThemeContext.tsx";
import type { ThemePreference } from "../context/ThemeContext.tsx";
import type { ActiveTab } from "../hooks/useWindowFileHandlers.ts";
import {
  CfDropLogo,
  CloudUploadIcon,
  GlobeIcon,
  HistoryIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from "./Icons.tsx";
import { cn } from "../lib/cn.ts";
import { Button, StatusDot } from "./ui/index.ts";

interface TopBarProps {
  tab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  config: SafeConfigSnapshot;
  historyCount: number;
  authBusy: boolean;
  onStartOAuthPkce: () => void;
  onChangeLocale: (next: Locale) => void;
  /** Leaves room for the macOS window buttons when the desktop app uses a hidden title bar. */
  insetForWindowControls?: boolean;
}

const THEME_CYCLE: ThemePreference[] = ["system", "light", "dark"];

export function TopBar({
  tab,
  onSelectTab,
  config,
  historyCount,
  authBusy,
  onStartOAuthPkce,
  onChangeLocale,
  insetForWindowControls = false,
}: TopBarProps) {
  const { t, locale, supportedLocales, localeInfo } = useI18n();
  const { preference, setPreference } = useTheme();

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(preference);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length]!;
    setPreference(next);
  };

  const themeTitle = `${t("settings.themeLabel")}: ${
    preference === "light"
      ? t("settings.themeLight")
      : preference === "dark"
        ? t("settings.themeDark")
        : t("settings.themeSystem")
  }`;

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    /** Label for the phone tab bar, where space is tight. */
    shortLabel: string;
    icon: React.ReactNode;
    count?: number;
  }> = [
    {
      id: "upload",
      label: t("nav.upload"),
      shortLabel: t("nav.upload"),
      icon: <CloudUploadIcon size={15} />,
    },
    {
      id: "history",
      label: t("nav.history"),
      shortLabel: t("nav.historyShort"),
      icon: <HistoryIcon size={15} />,
      ...(historyCount > 0 ? { count: historyCount } : {}),
    },
    {
      id: "settings",
      label: t("nav.settings"),
      shortLabel: t("nav.settingsShort"),
      icon: <SettingsIcon size={15} />,
    },
  ];

  return (
    <>
      <header
        className={cn(
          // The header doubles as the window drag area in the desktop app.
          // On phones the page itself scrolls, so the header sticks to the top.
          "sticky top-0 z-30 flex shrink-0 items-center justify-between gap-2 border-b border-border bg-background/95 px-4 py-2.5 backdrop-blur select-none [-webkit-app-region:drag] md:gap-4 md:bg-background md:px-7 md:py-3.5",
          insetForWindowControls && "ps-[86px] md:ps-[86px]",
        )}
      >
        <div className="flex shrink-0 items-center gap-2 [-webkit-app-region:no-drag]">
          <div className="flex items-center gap-2 text-[17px] font-bold tracking-tight whitespace-nowrap md:gap-2.5">
            <span className="grid size-7 shrink-0 place-items-center">
              <CfDropLogo size={20} />
            </span>
            <span>{t("app.name")}</span>
            <span className="hidden rounded-full border border-border px-2 py-0.5 text-[10.5px] font-bold tracking-[0.12em] text-faint-foreground uppercase lg:inline">
              BYOA
            </span>
          </div>
        </div>

        <nav
          aria-label={t("nav.ariaLabel")}
          className="hidden items-center gap-1 [-webkit-app-region:no-drag] md:flex"
        >
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                title={item.label}
                onClick={() => onSelectTab(item.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[13px] font-semibold whitespace-nowrap transition-colors lg:gap-2 lg:px-3.5 lg:text-sm",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  active
                    ? "bg-hover text-foreground"
                    : "text-muted-foreground hover:bg-hover hover:text-foreground",
                )}
              >
                {item.icon}
                {/* Icon-only between md and lg, where the full labels do not fit beside the logo. */}
                <span className="sr-only lg:not-sr-only">{item.label}</span>
                {item.count !== undefined && <CountBadge count={item.count} active={active} />}
              </button>
            );
          })}
        </nav>

        <div className="flex min-w-0 items-center gap-2 [-webkit-app-region:no-drag]">
          <Button
            variant="secondary"
            size="icon"
            onClick={cycleTheme}
            aria-label={themeTitle}
            title={themeTitle}
          >
            {preference === "light" ? (
              <SunIcon size={14} />
            ) : preference === "dark" ? (
              <MoonIcon size={14} />
            ) : (
              <MonitorIcon size={14} />
            )}
          </Button>

          <label className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface ps-2 pe-1 text-muted-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary">
            <GlobeIcon size={13} />
            <select
              aria-label={t("settings.languageLabel")}
              className="cursor-pointer appearance-none border-none bg-transparent px-1 py-0.5 text-[13px] font-medium text-foreground focus:outline-none"
              value={locale}
              onChange={(ev) => onChangeLocale(ev.target.value as Locale)}
            >
              {supportedLocales.map((code) => (
                <option key={code} value={code}>
                  {localeInfo[code].nativeName}
                </option>
              ))}
            </select>
          </label>

          {config.hasCredentials ? (
            <Button
              variant="secondary"
              size="sm"
              className="max-w-[9.5rem] min-w-0 shrink md:max-w-none"
              onClick={() => onSelectTab("settings")}
            >
              <StatusDot color="success" />
              <span className="truncate">
                {config.userEmail ||
                  (config.authMode === "oauth"
                    ? t("auth.connectedOAuth")
                    : t("auth.connectedToken"))}
              </span>
            </Button>
          ) : (
            // Phones show the sign-in card on the page instead, so the header stays one row.
            <Button
              variant="primary"
              size="sm"
              className="hidden sm:inline-flex"
              loading={authBusy}
              onClick={onStartOAuthPkce}
            >
              {t("auth.signInOAuth")}
            </Button>
          )}
        </div>
      </header>

      {/* Phones: the same navigation as a bottom tab bar, within thumb reach. Kept outside the
          header, whose backdrop filter would otherwise become its containing block. */}
      <nav
        aria-label={t("nav.ariaLabel")}
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {navItems.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              onClick={() => onSelectTab(item.id)}
              className={cn(
                "relative flex min-h-14 flex-col items-center justify-center gap-1 px-1 pt-2 pb-1.5 text-[11px] leading-tight font-semibold transition-colors",
                "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
                active ? "text-brand" : "text-muted-foreground",
              )}
            >
              <span className="relative">
                {React.cloneElement(item.icon as React.ReactElement<{ size?: number }>, {
                  size: 20,
                })}
                {item.count !== undefined && (
                  <span className="absolute -end-3 -top-1.5">
                    <CountBadge count={item.count} active={active} />
                  </span>
                )}
              </span>
              <span className="max-w-full truncate">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}

function CountBadge({ count, active }: { count: number; active: boolean }) {
  return (
    <span
      className={cn(
        "inline-grid h-[18px] min-w-[18px] place-items-center rounded-full border px-1.5 font-mono text-[11px] font-semibold",
        active
          ? "border-brand-border bg-brand-soft text-brand"
          : "border-border bg-surface text-muted-foreground",
      )}
    >
      {count}
    </span>
  );
}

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
import { Button, StatusDot } from "./Primitives.tsx";

interface TopBarProps {
  tab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  config: SafeConfigSnapshot;
  historyCount: number;
  authBusy: boolean;
  onStartOAuthPkce: () => void;
  onChangeLocale: (next: Locale) => void;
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
    icon: React.ReactNode;
    count?: number;
  }> = [
    { id: "upload", label: t("nav.upload"), icon: <CloudUploadIcon size={15} /> },
    {
      id: "history",
      label: t("nav.history"),
      icon: <HistoryIcon size={15} />,
      ...(historyCount > 0 ? { count: historyCount } : {}),
    },
    { id: "settings", label: t("nav.settings"), icon: <SettingsIcon size={15} /> },
  ];

  return (
    <header className="cf-topbar">
      <div className="cf-topbar-left">
        <div className="cf-brand">
          <span className="cf-brand-mark">
            <CfDropLogo size={20} />
          </span>
          <span>{t("app.name")}</span>
          <span className="cf-brand-tag">BYOA</span>
        </div>
      </div>

      <nav className="cf-topbar-center cf-nav" aria-label={t("nav.ariaLabel")}>
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className="cf-nav-item"
            data-active={tab === item.id}
            onClick={() => onSelectTab(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.count !== undefined && <span className="cf-nav-count">{item.count}</span>}
          </button>
        ))}
      </nav>

      <div className="cf-topbar-right">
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

        <label className="cf-topbar-lang">
          <GlobeIcon size={13} />
          <select
            aria-label={t("settings.languageLabel")}
            className="cf-select-bare"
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
          <Button variant="secondary" size="sm" onClick={() => onSelectTab("settings")}>
            <StatusDot color="success" />
            <span>
              {config.userEmail ||
                (config.authMode === "oauth"
                  ? t("auth.connectedOAuth")
                  : t("auth.connectedToken"))}
            </span>
          </Button>
        ) : (
          <Button
            variant="primary"
            size="sm"
            loading={authBusy}
            onClick={onStartOAuthPkce}
          >
            {t("auth.signInOAuth")}
          </Button>
        )}
      </div>
    </header>
  );
}

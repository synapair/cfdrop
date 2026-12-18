import React from "react";
import type { Locale, SafeConfigSnapshot } from "../../../shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import type { ActiveTab } from "../hooks/useWindowFileHandlers.ts";
import {
  CfDropLogo,
  CloudUploadIcon,
  GlobeIcon,
  HistoryIcon,
  SettingsIcon,
} from "./Icons.tsx";
import { Button, StatusDot } from "./Primitives.tsx";

interface TopBarProps {
  tab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  config: SafeConfigSnapshot;
  authBusy: boolean;
  onStartOAuthPkce: () => void;
  onChangeLocale: (next: Locale) => void;
}

export function TopBar({
  tab,
  onSelectTab,
  config,
  authBusy,
  onStartOAuthPkce,
  onChangeLocale,
}: TopBarProps) {
  const { t, locale, supportedLocales, localeInfo } = useI18n();

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: "upload", label: t("nav.upload"), icon: <CloudUploadIcon size={15} /> },
    { id: "history", label: t("nav.history"), icon: <HistoryIcon size={15} /> },
    { id: "settings", label: t("nav.settings"), icon: <SettingsIcon size={15} /> },
  ];

  return (
    <header className="cf-topbar">
      <div className="cf-topbar-left">
        <div className="cf-brand">
          <span className="cf-brand-mark">
            <CfDropLogo size={28} />
          </span>
          <span>{t("app.name")}</span>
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
            {item.label}
          </button>
        ))}
      </nav>

      <div className="cf-topbar-right">
        <label className="cf-topbar-lang">
          <GlobeIcon size={14} />
          <select
            aria-label={t("settings.languageLabel")}
            className="cf-select cf-select-compact"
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
            {config.userEmail ||
              (config.authMode === "oauth"
                ? t("auth.connectedOAuth")
                : t("auth.connectedToken"))}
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

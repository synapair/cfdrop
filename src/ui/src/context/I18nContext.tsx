import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_LOCALE,
  LOCALE_INFO,
  SUPPORTED_LOCALES,
  createAppTranslator,
  normalizeLocale,
} from "../../../../src/shared/index.ts";
import type { AppTranslator, Locale } from "../../../../src/shared/index.ts";

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: AppTranslator;
  supportedLocales: typeof SUPPORTED_LOCALES;
  localeInfo: typeof LOCALE_INFO;
}

const STORAGE_KEY = "cfdrop-locale";
const I18nContext = createContext<I18nContextValue | null>(null);

function detectInitialLocale(initialLocale?: Locale): Locale {
  if (initialLocale) return normalizeLocale(initialLocale, DEFAULT_LOCALE);
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) return normalizeLocale(saved, DEFAULT_LOCALE);
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_LOCALE;
}

export function I18nProvider({
  initialLocale,
  onLocaleChange,
  children,
}: {
  initialLocale?: Locale;
  onLocaleChange?: (locale: Locale) => void;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(() => detectInitialLocale(initialLocale));

  useEffect(() => {
    if (initialLocale) {
      setLocaleState(normalizeLocale(initialLocale, DEFAULT_LOCALE));
    }
  }, [initialLocale]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = (next: Locale) => {
    const normalized = normalizeLocale(next, DEFAULT_LOCALE);
    setLocaleState(normalized);
    try {
      window.localStorage.setItem(STORAGE_KEY, normalized);
    } catch {
      // Ignore storage errors
    }
    onLocaleChange?.(normalized);
  };

  const t = useMemo(() => createAppTranslator(locale), [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t,
      supportedLocales: SUPPORTED_LOCALES,
      localeInfo: LOCALE_INFO,
    }),
    [locale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}

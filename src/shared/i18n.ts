/**
 * Shared internationalization (i18n) locale definitions and helpers.
 *
 * Default base language is English (`en`), with major global languages supported:
 * English (en, default), German (de), Spanish (es), French (fr), Japanese (ja),
 * Korean (ko), and Simplified Chinese (zh). Non-English locales are listed by code.
 */

export const SUPPORTED_LOCALES = ["en", "de", "es", "fr", "ja", "ko", "zh"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

export interface LocaleInfo {
  code: Locale;
  nativeName: string;
  englishName: string;
}

export const LOCALE_INFO: Record<Locale, LocaleInfo> = {
  en: { code: "en", nativeName: "English", englishName: "English" },
  ja: { code: "ja", nativeName: "日本語", englishName: "Japanese" },
  zh: { code: "zh", nativeName: "简体中文", englishName: "Chinese (Simplified)" },
  ko: { code: "ko", nativeName: "한국어", englishName: "Korean" },
  es: { code: "es", nativeName: "Español", englishName: "Spanish" },
  fr: { code: "fr", nativeName: "Français", englishName: "French" },
  de: { code: "de", nativeName: "Deutsch", englishName: "German" },
};

const SUPPORTED_SET = new Set<string>(SUPPORTED_LOCALES);

/**
 * Normalize a language tag (e.g. "ja-JP", "zh_CN", "EN") to a supported Locale.
 * Falls back to `fallback` (default: `"en"`).
 */
export function normalizeLocale(
  raw: string | undefined | null,
  fallback: Locale = DEFAULT_LOCALE,
): Locale {
  if (!raw) return fallback;
  const cleaned = raw.trim().toLowerCase().replace(/_/g, "-");
  if (!cleaned) return fallback;

  if (SUPPORTED_SET.has(cleaned)) {
    return cleaned as Locale;
  }

  const primary = cleaned.split("-")[0]!;
  if (SUPPORTED_SET.has(primary)) {
    return primary as Locale;
  }

  return fallback;
}

/**
 * Parse an HTTP `Accept-Language` header and pick the best supported locale.
 */
export function parseAcceptLanguage(
  header: string | null | undefined,
  fallback: Locale = DEFAULT_LOCALE,
): Locale {
  if (!header) return fallback;

  const candidates = header
    .split(",")
    .map((part) => {
      const [langPart, ...params] = part.trim().split(";");
      let q = 1;
      for (const param of params) {
        const trimmed = param.trim();
        if (trimmed.startsWith("q=")) {
          const parsed = Number(trimmed.slice(2));
          if (!Number.isNaN(parsed)) q = parsed;
        }
      }
      return { lang: (langPart ?? "").trim().toLowerCase(), q };
    })
    .filter((entry) => entry.lang && entry.q > 0)
    .sort((a, b) => b.q - a.q);

  for (const { lang } of candidates) {
    if (lang === "*") return fallback;
    const primary = lang.split("-")[0]!;
    if (SUPPORTED_SET.has(lang)) return lang as Locale;
    if (SUPPORTED_SET.has(primary)) return primary as Locale;
  }

  return fallback;
}

/**
 * Simple `{key}` template interpolation helper.
 */
export function interpolate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) =>
    key in params ? String(params[key]) : `{${key}}`,
  );
}

/**
 * Detect preferred locale from an ordered list of language tags (e.g. `navigator.languages`
 * or `Intl.DateTimeFormat().resolvedOptions().locale`), falling back to `fallback`.
 */
export function detectPreferredLocale(
  candidates: readonly (string | undefined | null)[],
  fallback: Locale = DEFAULT_LOCALE,
): Locale {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const cleaned = candidate.trim().toLowerCase().replace(/_/g, "-");
    if (!cleaned) continue;
    if (SUPPORTED_SET.has(cleaned)) return cleaned as Locale;
    const primary = cleaned.split("-")[0]!;
    if (SUPPORTED_SET.has(primary)) return primary as Locale;
  }
  return fallback;
}

export type CatalogTranslator<K extends string> = (
  key: K,
  params?: Record<string, string | number>,
) => string;

/**
 * Generic typed translator factory shared by CLI, Desktop GUI, and Web App.
 * Automatically falls back to the English (`en`) catalog if a key is missing.
 */
export function createCatalogTranslator<T extends Record<string, string>>(
  catalogs: Record<Locale, T>,
  locale?: string | null,
): CatalogTranslator<Extract<keyof T, string>> {
  const resolved = normalizeLocale(locale, DEFAULT_LOCALE);
  const messages = catalogs[resolved];
  const fallbackMessages = catalogs[DEFAULT_LOCALE];
  return (key, params) => {
    const template = messages[key] ?? fallbackMessages[key] ?? String(key);
    return interpolate(template, params);
  };
}

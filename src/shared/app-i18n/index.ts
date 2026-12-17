/**
 * Unified GUI & Web Application Internationalization Registry.
 * Shares the exact same locale list (`en`, `ja`, `zh`, `ko`, `es`, `fr`, `de`)
 * and `createCatalogTranslator` primitive as the CLI and Gateway Worker.
 */

import {
  DEFAULT_LOCALE,
  createCatalogTranslator,
  normalizeLocale,
} from "../i18n.ts";
import type { CatalogTranslator, Locale } from "../i18n.ts";
import { de } from "./de.ts";
import { en } from "./en.ts";
import type { AppMessageKey, AppMessages } from "./en.ts";
import { es } from "./es.ts";
import { fr } from "./fr.ts";
import { ja } from "./ja.ts";
import { ko } from "./ko.ts";
import { zh } from "./zh.ts";

export const APP_CATALOGS: Record<Locale, AppMessages> = {
  en,
  ja,
  zh,
  ko,
  es,
  fr,
  de,
};

export type AppTranslator = CatalogTranslator<AppMessageKey>;

export function getAppMessages(locale?: string | null): AppMessages {
  const resolved = normalizeLocale(locale, DEFAULT_LOCALE);
  return APP_CATALOGS[resolved];
}

export function createAppTranslator(locale?: string | null): AppTranslator {
  return createCatalogTranslator(APP_CATALOGS, locale);
}

export type { AppMessageKey, AppMessages };

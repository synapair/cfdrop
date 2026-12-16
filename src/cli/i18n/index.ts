/**
 * CLI Internationalization registry & translator factory.
 *
 * Base default language: English (`en`).
 * Supported major languages: `en`, `ja`, `zh`, `ko`, `es`, `fr`, `de`.
 */

import { DEFAULT_LOCALE, interpolate, normalizeLocale } from "../../shared/i18n.ts";
import type { Locale } from "../../shared/i18n.ts";
import { de } from "./de.ts";
import { en } from "./en.ts";
import type { CliMessages, MessageKey } from "./en.ts";
import { es } from "./es.ts";
import { fr } from "./fr.ts";
import { ja } from "./ja.ts";
import { ko } from "./ko.ts";
import { zh } from "./zh.ts";

export const CLI_CATALOGS: Record<Locale, CliMessages> = {
  en,
  ja,
  zh,
  ko,
  es,
  fr,
  de,
};

export type Translator = (
  key: MessageKey,
  params?: Record<string, string | number>,
) => string;

export function getMessages(locale?: string): CliMessages {
  const resolved = normalizeLocale(locale, DEFAULT_LOCALE);
  return CLI_CATALOGS[resolved];
}

export function createTranslator(locale?: string): Translator {
  const messages = getMessages(locale);
  return (key, params) => interpolate(messages[key] ?? en[key], params);
}

export type { CliMessages, MessageKey };

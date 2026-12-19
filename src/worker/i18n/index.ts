import { DEFAULT_LOCALE, normalizeLocale, parseAcceptLanguage } from "../../shared/i18n.ts";
import type { Locale } from "../../shared/i18n.ts";
import { de } from "./de.ts";
import { en } from "./en.ts";
import type { WorkerMessageKey, WorkerMessages } from "./en.ts";
import { es } from "./es.ts";
import { fr } from "./fr.ts";
import { ja } from "./ja.ts";
import { ko } from "./ko.ts";
import { zh } from "./zh.ts";

export type { WorkerMessageKey, WorkerMessages };

export const WORKER_CATALOGS: Record<Locale, WorkerMessages> = {
  en,
  ja,
  zh,
  ko,
  es,
  fr,
  de,
};

export function resolveWorkerLocale(
  acceptLanguage: string | null | undefined,
  defaultLang?: string | null,
): { lang: Locale; strings: WorkerMessages } {
  const fallback = normalizeLocale(defaultLang, DEFAULT_LOCALE);
  const lang = parseAcceptLanguage(acceptLanguage, fallback);
  return { lang, strings: WORKER_CATALOGS[lang] };
}

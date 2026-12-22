/**
 * What search engines read: one URL per language, the tags in each page's <head>, robots.txt, and
 * the sitemap. Used by the Vite build, the hosted Worker, and the browser.
 *
 * Pages are built with root-relative URLs, because the domain is only known per request;
 * `absoluteUrls` completes them.
 */

import { createAppTranslator } from "../shared/app-i18n/index.ts";
import { AUTHOR_NAME, AUTHOR_URL, REPOSITORY_URL } from "../shared/brand.ts";
import { DEFAULT_LOCALE, LOCALE_INFO, SUPPORTED_LOCALES } from "../shared/i18n.ts";
import type { Locale } from "../shared/i18n.ts";
import { ABOUT } from "./i18n/about.ts";

export const CLI_COMMAND = "npx cfdrop-cli";
export const DOWNLOAD_URL = `${REPOSITORY_URL}/releases/latest`;

const OG_LOCALES: Record<Locale, string> = {
  en: "en_US",
  de: "de_DE",
  es: "es_ES",
  fr: "fr_FR",
  ja: "ja_JP",
  ko: "ko_KR",
  zh: "zh_CN",
};

/** `/` is English, or the visitor's own language; the others have a fixed URL such as `/ja/`. */
export function pathForLocale(locale: Locale): string {
  return locale === DEFAULT_LOCALE ? "/" : `/${locale}/`;
}

/** The language a URL asks for, or undefined when it leaves the choice to the visitor. */
export function localeFromPath(pathname: string): Locale | undefined {
  const first = pathname.split("/")[1];
  return SUPPORTED_LOCALES.find((locale) => locale !== DEFAULT_LOCALE && locale === first);
}

export function pageTitle(locale: Locale): string {
  return `CF Drop \u2014 ${createAppTranslator(locale)("app.tagline")}`;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const hreflang = (locale: Locale) => (locale === "zh" ? "zh-Hans" : locale);

/** Every language version of the page, for hreflang. */
const ALTERNATES = [
  ...SUPPORTED_LOCALES.map((locale) => ({ lang: hreflang(locale), path: pathForLocale(locale) })),
  { lang: "x-default", path: "/" },
];

function structuredData(locale: Locale): string {
  const author = { "@type": "Organization", name: AUTHOR_NAME, url: AUTHOR_URL };
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", name: "CF Drop", alternateName: "cfdrop", url: "/", publisher: author },
      {
        "@type": "WebApplication",
        name: "CF Drop",
        description: ABOUT[locale].description,
        url: pathForLocale(locale),
        image: "/og-image.png",
        inLanguage: hreflang(locale),
        applicationCategory: "UtilitiesApplication",
        operatingSystem: "Any",
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        author,
        sameAs: [REPOSITORY_URL],
      },
    ],
  };
  // "<" is escaped so that no text can close the script element early.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function headTags(locale: Locale): string {
  const title = escapeHtml(pageTitle(locale));
  const description = escapeHtml(ABOUT[locale].description);
  return [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${pathForLocale(locale)}" />`,
    ...ALTERNATES.map(
      ({ lang, path }) => `<link rel="alternate" hreflang="${lang}" href="${path}" />`,
    ),
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:locale" content="${OG_LOCALES[locale]}" />`,
    `<meta property="og:url" content="${pathForLocale(locale)}" />`,
    `<script type="application/ld+json">${structuredData(locale)}</script>`,
  ].join("\n    ");
}

/** The page's text for readers and crawlers that do not run JavaScript. */
function noscript(locale: Locale): string {
  const text = ABOUT[locale];
  const p = (value: string) => `<p>${escapeHtml(value)}</p>`;
  return [
    "<noscript>",
    `<h1>${escapeHtml(pageTitle(locale))}</h1>`,
    `<h2>${escapeHtml(text.heading)}</h2>`,
    p(text.intro),
    `<h2>${escapeHtml(text.stepsHeading)}</h2>`,
    `<ol>${text.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>`,
    ...text.questions.map((q) => `<h3>${escapeHtml(q.question)}</h3>${p(q.answer)}`),
    `<h2>${escapeHtml(text.appsHeading)}</h2>`,
    p(text.apps),
    `<p><code>${CLI_COMMAND}</code> <a href="${DOWNLOAD_URL}">${escapeHtml(text.download)}</a></p>`,
    `<p>${SUPPORTED_LOCALES.map((code) => `<a href="${pathForLocale(code)}" hreflang="${hreflang(code)}">${LOCALE_INFO[code].nativeName}</a>`).join(" ")}</p>`,
    "</noscript>",
  ].join("\n    ");
}

/** Fills in one language of `index.html`. */
export function renderPage(template: string, locale: Locale): string {
  return template
    .replace(/<html lang="[^"]*"/, () => `<html lang="${locale}"`)
    .replace("<!-- seo:head -->", () => headTags(locale))
    .replace("<!-- seo:body -->", () => noscript(locale));
}

/** Completes the root-relative URLs that crawlers need in full. */
export function absoluteUrls(html: string, origin: string): string {
  return html
    .replace(/(<meta property="og:(?:image|url)" content=")\//g, `$1${origin}/`)
    .replace(/(<link rel="(?:canonical|alternate)"[^>]* href=")\//g, `$1${origin}/`)
    .replace(/(<script type="application\/ld\+json">)(.*?)(<\/script>)/gs, (_, open, json, close) =>
      `${open}${json.replace(/("(?:url|image)":")\//g, `$1${origin}/`)}${close}`,
    );
}

/** /api/ is not blocked: the page needs /api/runtime to render, also for search engines. */
export function robotsTxt(origin: string): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;
}

export function sitemapXml(origin: string): string {
  const alternates = ALTERNATES.map(
    ({ lang, path }) =>
      `    <xhtml:link rel="alternate" hreflang="${lang}" href="${origin}${path}"/>`,
  ).join("\n");
  const urls = SUPPORTED_LOCALES.map(
    (locale) => `  <url>\n    <loc>${origin}${pathForLocale(locale)}</loc>\n${alternates}\n  </url>`,
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

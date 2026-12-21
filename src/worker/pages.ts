/**
 * Escaped, CSP-hardened Edge HTML page renderers for CF Drop Worker
 * (Root active status, Password Protected unlock form, Link Expired, 404 Not Found, Config Error).
 */

import { AUTHOR_NAME, AUTHOR_URL, REPOSITORY_URL } from "../shared/brand.ts";
import type { FileMetadata } from "../shared/types.ts";
import { buildCookiePath } from "./auth.ts";
import type { WorkerMessages } from "./i18n/index.ts";

export type PageTone = "active" | "lock" | "expired" | "missing" | "error";

const BRAND_LOGO_SVG = `<svg width="24" height="24" viewBox="0 0 1024 1024" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M241.5,769.04h511.43c87.58.27,158.8-70.52,159.07-158.1.26-87-69.61-157.96-156.59-159.05,4.38-104.28-76.6-192.37-180.88-196.75-83.93-3.53-160.12,48.77-186.99,128.36-63.31-20.07-130.91,14.97-150.98,78.29-4.98,15.69-6.68,32.24-5,48.62-71.32,5.5-124.67,67.77-119.17,139.08,5.2,67.46,61.45,119.54,129.11,119.55ZM511.09,414.86c34.36,50.22,92.51,130.83,92.51,183.69s-41.42,92.51-92.51,92.51-92.51-41.42-92.51-92.51,58.15-133.48,92.51-183.69Z"/></svg>`;

/** The CF Drop mark as a data URI favicon (allowed by `img-src data:`). */
const FAVICON_DATA_URI = `data:image/svg+xml,${encodeURIComponent(
  BRAND_LOGO_SVG.replace('width="24" height="24" ', 'xmlns="http://www.w3.org/2000/svg" ')
    .replace(' aria-hidden="true"', "")
    .replace('fill="currentColor"', 'fill="#f47d20"'),
)}`;

const TONE_ICONS: Record<PageTone, string> = {
  active: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
  lock: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  expired: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  missing: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="9.5" x2="14.5" y1="12.5" y2="17.5"/><line x1="14.5" x2="9.5" y1="12.5" y2="17.5"/></svg>`,
  error: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" x2="12" y1="9" y2="13"/><line x1="12" x2="12.01" y1="17" y2="17"/></svg>`,
};

const FILE_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>`;

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatEdgeBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]!}`;
}

function shortMimeLabel(contentType: string, fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot >= 0 && dot < fileName.length - 1) {
    const ext = fileName.slice(dot + 1).toUpperCase();
    if (ext.length <= 6) return ext;
  }
  const base = (contentType.split(";")[0] ?? "").split("/")[1] ?? "FILE";
  return base.replace(/^x-/, "").toUpperCase().slice(0, 8) || "FILE";
}

export function htmlResponse(
  html: string,
  status: number,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    Pragma: "no-cache",
    Vary: "Accept-Language",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'",
    // Shared links are private by default: keep them out of search results.
    "X-Robots-Tag": "noindex, nofollow",
  });
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new Response(html, { status, headers });
}

function renderLayout(options: {
  lang: string;
  pageTitle: string;
  siteTitle: string;
  poweredBy: string;
  /** Lead-in for the author credit, e.g. "Made by". */
  madeBy?: string;
  tone: PageTone;
  bodyHtml: string;
}): string {
  const { lang, pageTitle, siteTitle, poweredBy, madeBy = "Made by", tone, bodyHtml } = options;
  const fullTitle = pageTitle === siteTitle ? siteTitle : `${pageTitle} — ${siteTitle}`;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
  <meta name="theme-color" content="#0b0f24" media="(prefers-color-scheme: dark)" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${escapeHtml(siteTitle)}" />
  <meta property="og:title" content="${escapeHtml(fullTitle)}" />
  <link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
  <title>${escapeHtml(fullTitle)}</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg-canvas: #ffffff;
      --bg-surface: #ffffff;
      --bg-elevated: #f7f8fb;
      --bg-input: #ffffff;
      --border-subtle: #e6e9f2;
      --border-default: #dde1ec;
      --text-primary: #0e1330;
      --text-secondary: #525b7a;
      --text-muted: #6b7391;
      --accent: #c2410c;
      --accent-fill: #c2410c;
      --accent-fill-hover: #9a3412;
      --accent-soft: rgba(234, 88, 12, 0.07);
      --accent-border: rgba(234, 88, 12, 0.3);
      --success: #007a5c;
      --success-soft: rgba(0, 200, 150, 0.08);
      --success-border: rgba(0, 200, 150, 0.35);
      --mint: #00c896;
      --warning: #a15c00;
      --warning-soft: rgba(217, 119, 6, 0.07);
      --warning-border: rgba(217, 119, 6, 0.3);
      --danger: #c62828;
      --danger-soft: rgba(220, 38, 38, 0.06);
      --danger-border: rgba(220, 38, 38, 0.28);
      --danger-text: #c62828;
      --focus-ring: 0 0 0 2px #ffffff, 0 0 0 4px #ea580c;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg-canvas: #0b0f24;
        --bg-surface: #0b0f24;
        --bg-elevated: #121733;
        --bg-input: #0b0f24;
        --border-subtle: #1f2647;
        --border-default: #2a3256;
        --text-primary: #eef0fa;
        --text-secondary: #a3aac6;
        --text-muted: #7f87a8;
        --accent: #fb923c;
        --accent-fill: #c2410c;
        --accent-fill-hover: #9a3412;
        --accent-soft: rgba(244, 125, 32, 0.12);
        --accent-border: rgba(244, 125, 32, 0.36);
        --success: #2fdcae;
        --success-soft: rgba(0, 200, 150, 0.1);
        --success-border: rgba(0, 200, 150, 0.35);
        --warning: #f5b04a;
        --warning-soft: rgba(245, 158, 11, 0.1);
        --warning-border: rgba(245, 158, 11, 0.32);
        --danger: #ff7a7a;
        --danger-soft: rgba(239, 68, 68, 0.1);
        --danger-border: rgba(239, 68, 68, 0.34);
        --danger-text: #ff9a9a;
        --focus-ring: 0 0 0 2px #0b0f24, 0 0 0 4px #fb923c;
      }
    }
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", "Hiragino Sans", "Noto Sans JP", sans-serif;
      font-size: 15px;
      line-height: 1.6;
      background: var(--bg-canvas);
      color: var(--text-primary);
      padding: 32px 20px;
      -webkit-font-smoothing: antialiased;
      /* Phrase-aware line breaks in CJK for every element, headings included. */
      line-break: strict;
      word-break: auto-phrase;
    }
    .shell { width: 100%; max-width: 440px; }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 28px;
      color: var(--text-primary);
      font-weight: 700;
      font-size: 17px;
      letter-spacing: -0.01em;
    }
    .brand-logo { color: #f47d20; display: inline-flex; }
    .card {
      width: 100%;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 14px;
      padding: 32px 28px;
    }
    .icon-badge {
      width: 46px;
      height: 46px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      margin-bottom: 20px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      color: var(--text-secondary);
    }
    .icon-badge[data-tone="active"] {
      background: var(--success-soft);
      border-color: var(--success-border);
      color: var(--success);
    }
    .icon-badge[data-tone="lock"] {
      background: var(--accent-soft);
      border-color: var(--accent-border);
      color: var(--accent);
    }
    .icon-badge[data-tone="expired"] {
      background: var(--warning-soft);
      border-color: var(--warning-border);
      color: var(--warning);
    }
    .icon-badge[data-tone="error"] {
      background: var(--danger-soft);
      border-color: var(--danger-border);
      color: var(--danger);
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 12.5px;
      font-weight: 600;
      background: var(--success-soft);
      border: 1px solid var(--success-border);
      color: var(--success);
      margin-bottom: 14px;
    }
    .status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--mint);
    }
    h1 {
      margin: 0 0 10px;
      font-size: 24px;
      font-weight: 800;
      line-height: 1.2;
      letter-spacing: -0.03em;
      color: var(--text-primary);
      text-wrap: balance;
    }
    p {
      margin: 0 0 24px;
      font-size: 15px;
      color: var(--text-secondary);
      line-height: 1.6;
      text-wrap: pretty;
    }
    p:last-child { margin-bottom: 0; }
    .file-card {
      display: flex;
      align-items: center;
      gap: 12px;
      background: var(--bg-elevated);
      border: 1px solid var(--border-subtle);
      padding: 12px 14px;
      border-radius: 12px;
      margin-bottom: 24px;
    }
    .file-icon {
      width: 36px;
      height: 36px;
      border-radius: 9px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      color: var(--accent);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .file-details { min-width: 0; flex: 1; }
    .file-name {
      font-weight: 600;
      font-size: 14px;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .file-sub {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 2px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
      font-size: 12px;
      color: var(--text-muted);
    }
    .mime-pill {
      padding: 1px 6px;
      border-radius: 5px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      color: var(--text-secondary);
      font-weight: 600;
      font-size: 11px;
    }
    label {
      display: block;
      font-size: 13.5px;
      font-weight: 600;
      margin-bottom: 8px;
      color: var(--text-primary);
    }
    input[type="password"] {
      width: 100%;
      min-height: 46px;
      padding: 10px 14px;
      border-radius: 10px;
      border: 1px solid var(--border-default);
      background: var(--bg-input);
      color: var(--text-primary);
      font-family: inherit;
      font-size: 15px;
      margin-bottom: 14px;
      transition: border-color 150ms ease, box-shadow 150ms ease;
    }
    input[type="password"]::placeholder { color: var(--text-muted); }
    input[type="password"]:focus {
      outline: none;
      border-color: var(--accent);
      box-shadow: 0 0 0 3px var(--accent-soft);
    }
    button[type="submit"] {
      width: 100%;
      min-height: 46px;
      padding: 0 22px;
      border: 1px solid transparent;
      border-radius: 10px;
      background: var(--accent-fill);
      color: #ffffff;
      font-family: inherit;
      font-weight: 600;
      font-size: 16px;
      cursor: pointer;
      transition: background-color 150ms ease;
    }
    button[type="submit"]:hover { background: var(--accent-fill-hover); }
    button[type="submit"]:focus-visible { outline: none; box-shadow: var(--focus-ring); }
    .error {
      background: var(--danger-soft);
      border: 1px solid var(--danger-border);
      color: var(--danger-text);
      padding: 10px 14px;
      border-radius: 10px;
      font-size: 14px;
      margin-bottom: 16px;
    }
    .footer {
      margin-top: 24px;
      padding-top: 20px;
      border-top: 1px solid var(--border-subtle);
      font-size: 13px;
      color: var(--text-muted);
    }
    .footer a {
      color: inherit;
      font-weight: 600;
      text-decoration: none;
      text-underline-offset: 3px;
    }
    .footer a:hover { color: var(--accent); text-decoration: underline; }
    .footer a:focus-visible { outline: 2px solid var(--accent-fill); outline-offset: 2px; border-radius: 4px; }
    @media (prefers-reduced-motion: reduce) {
      * { transition: none !important; }
    }
    @media (max-width: 400px) {
      body { padding: 20px 14px; }
      .card { padding: 24px 18px; }
      h1 { font-size: 22px; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <div class="brand">
      <span class="brand-logo">${BRAND_LOGO_SVG}</span>
      <span>${escapeHtml(siteTitle)}</span>
    </div>
    <main class="card">
      <div class="icon-badge" data-tone="${escapeHtml(tone)}">${TONE_ICONS[tone]}</div>
      ${bodyHtml}
    </main>
    <footer class="footer">
      <a href="${REPOSITORY_URL}" target="_blank" rel="noopener">${escapeHtml(poweredBy)}</a>
      <span aria-hidden="true"> · </span>
      ${escapeHtml(madeBy)} <a href="${AUTHOR_URL}" target="_blank" rel="noopener">${AUTHOR_NAME}</a>
    </footer>
  </div>
</body>
</html>`;
}

export function renderPasswordForm(
  lang: string,
  strings: WorkerMessages,
  siteTitle: string,
  meta: FileMetadata,
  errorMessage?: string,
): string {
  const errorBanner = errorMessage
    ? `<div class="error" role="alert">${escapeHtml(errorMessage)}</div>`
    : "";
  const mimeBadge = shortMimeLabel(meta.contentType, meta.fileName);
  const formattedSize = formatEdgeBytes(meta.size);

  return renderLayout({
    lang,
    pageTitle: strings.authPageTitle,
    siteTitle,
    poweredBy: strings.poweredBy,
    madeBy: strings.madeBy,
    tone: "lock",
    bodyHtml: `<h1>${escapeHtml(strings.authHeading)}</h1>
      <p>${escapeHtml(strings.authDesc)}</p>
      <div class="file-card">
        <div class="file-icon">${FILE_ICON_SVG}</div>
        <div class="file-details">
          <div class="file-name" title="${escapeHtml(meta.fileName)}">${escapeHtml(meta.fileName)}</div>
          <div class="file-sub">
            <span class="mime-pill">${escapeHtml(mimeBadge)}</span>
            <span>${escapeHtml(formattedSize)}</span>
          </div>
        </div>
      </div>
      ${errorBanner}
      <form method="POST" action="${escapeHtml(buildCookiePath(meta.slug))}">
        <label for="password">${escapeHtml(strings.authLabel)}</label>
        <input id="password" name="password" type="password" placeholder="${escapeHtml(strings.authPlaceholder)}" required autofocus autocomplete="current-password" />
        <button type="submit">${escapeHtml(strings.authSubmit)}</button>
      </form>`,
  });
}

export function renderStatusPage(options: {
  lang: string;
  siteTitle: string;
  heading: string;
  description: string;
  poweredBy: string;
  madeBy?: string;
  tone?: PageTone;
  activeBadgeText?: string;
}): string {
  const {
    lang,
    siteTitle,
    heading,
    description,
    poweredBy,
    madeBy,
    tone = "missing",
    activeBadgeText,
  } = options;
  const pillHtml = activeBadgeText
    ? `<div class="status-pill"><span class="status-dot"></span>${escapeHtml(activeBadgeText)}</div>`
    : "";

  return renderLayout({
    lang,
    pageTitle: heading,
    siteTitle,
    poweredBy,
    madeBy,
    tone,
    bodyHtml: `${pillHtml}
      <h1>${escapeHtml(heading)}</h1>
      <p>${escapeHtml(description)}</p>`,
  });
}

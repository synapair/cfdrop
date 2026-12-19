/**
 * Escaped, CSP-hardened Edge HTML page renderers for CF Drop Worker
 * (Root active status, Password Protected unlock form, Link Expired, 404 Not Found, Config Error).
 */

import type { FileMetadata } from "../shared/types.ts";
import { buildCookiePath } from "./auth.ts";
import type { WorkerMessages } from "./i18n/index.ts";

export type PageTone = "active" | "lock" | "expired" | "missing" | "error";

const BRAND_LOGO_SVG = `<svg width="24" height="24" viewBox="0 0 1024 1024" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M241.5,769.04h511.43c87.58.27,158.8-70.52,159.07-158.1.26-87-69.61-157.96-156.59-159.05,4.38-104.28-76.6-192.37-180.88-196.75-83.93-3.53-160.12,48.77-186.99,128.36-63.31-20.07-130.91,14.97-150.98,78.29-4.98,15.69-6.68,32.24-5,48.62-71.32,5.5-124.67,67.77-119.17,139.08,5.2,67.46,61.45,119.54,129.11,119.55ZM511.09,414.86c34.36,50.22,92.51,130.83,92.51,183.69s-41.42,92.51-92.51,92.51-92.51-41.42-92.51-92.51,58.15-133.48,92.51-183.69Z"/></svg>`;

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
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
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
  tone: PageTone;
  bodyHtml: string;
}): string {
  const { lang, pageTitle, siteTitle, poweredBy, tone, bodyHtml } = options;
  const fullTitle = pageTitle === siteTitle ? siteTitle : `${pageTitle} — ${siteTitle}`;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(fullTitle)}</title>
  <style>
    :root {
      color-scheme: dark light;
      --bg-canvas: #090b10;
      --bg-glow: rgba(244, 125, 32, 0.11);
      --bg-glow-secondary: rgba(56, 189, 248, 0.05);
      --bg-surface: #121722;
      --bg-elevated: #171e2c;
      --bg-input: #0c1018;
      --border-subtle: rgba(148, 163, 184, 0.14);
      --border-default: rgba(148, 163, 184, 0.24);
      --surface-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.06);
      --text-primary: #f1f5f9;
      --text-secondary: #94a3b8;
      --text-muted: #64748b;
      --accent: #f47d20;
      --accent-hover: #fb923c;
      --accent-soft: rgba(244, 125, 32, 0.14);
      --accent-border: rgba(244, 125, 32, 0.36);
      --success: #22c55e;
      --success-soft: rgba(34, 197, 94, 0.14);
      --success-border: rgba(34, 197, 94, 0.34);
      --warning: #f59e0b;
      --warning-soft: rgba(245, 158, 11, 0.14);
      --warning-border: rgba(245, 158, 11, 0.36);
      --danger: #ef4444;
      --danger-soft: rgba(239, 68, 68, 0.13);
      --danger-border: rgba(239, 68, 68, 0.36);
      --danger-text: #fca5a5;
      --focus-ring: 0 0 0 3px rgba(244, 125, 32, 0.28);
      --shadow: 0 24px 60px rgba(0, 0, 0, 0.55), 0 4px 16px rgba(0, 0, 0, 0.35);
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg-canvas: #f6f8fb;
        --bg-glow: rgba(244, 125, 32, 0.09);
        --bg-glow-secondary: rgba(14, 165, 233, 0.05);
        --bg-surface: #ffffff;
        --bg-elevated: #f8fafc;
        --bg-input: #ffffff;
        --border-subtle: #e2e8f0;
        --border-default: #cbd5e1;
        --surface-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.9);
        --text-primary: #0f172a;
        --text-secondary: #475569;
        --text-muted: #64748b;
        --accent: #ea580c;
        --accent-hover: #f47d20;
        --accent-soft: rgba(234, 88, 12, 0.1);
        --accent-border: rgba(234, 88, 12, 0.3);
        --success: #16a34a;
        --success-soft: rgba(22, 163, 74, 0.1);
        --success-border: rgba(22, 163, 74, 0.28);
        --warning: #d97706;
        --warning-soft: rgba(217, 119, 6, 0.1);
        --warning-border: rgba(217, 119, 6, 0.28);
        --danger: #dc2626;
        --danger-soft: rgba(220, 38, 38, 0.08);
        --danger-border: rgba(220, 38, 38, 0.28);
        --danger-text: #dc2626;
        --focus-ring: 0 0 0 3px rgba(234, 88, 12, 0.2);
        --shadow: 0 20px 50px rgba(15, 23, 42, 0.09), 0 2px 10px rgba(15, 23, 42, 0.04);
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
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif;
      font-size: 14px;
      line-height: 1.55;
      background-color: var(--bg-canvas);
      background-image:
        radial-gradient(640px circle at 50% 0%, var(--bg-glow), transparent 70%),
        radial-gradient(520px circle at 85% 95%, var(--bg-glow-secondary), transparent 70%);
      color: var(--text-primary);
      padding: 28px 20px;
      -webkit-font-smoothing: antialiased;
    }
    .shell { width: 100%; max-width: 432px; }
    .brand {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 9px;
      margin-bottom: 18px;
      color: var(--text-primary);
      font-weight: 700;
      font-size: 15px;
      letter-spacing: -0.02em;
    }
    .brand-logo { color: #f47d20; display: inline-flex; }
    .card {
      width: 100%;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 20px;
      padding: 30px 28px;
      box-shadow: var(--shadow), var(--surface-highlight);
    }
    .icon-badge {
      width: 46px;
      height: 46px;
      border-radius: 13px;
      display: grid;
      place-items: center;
      margin-bottom: 18px;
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
      font-size: 11.5px;
      font-weight: 600;
      background: var(--success-soft);
      border: 1px solid var(--success-border);
      color: var(--success);
      margin-bottom: 12px;
    }
    .status-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: var(--text-primary);
      text-wrap: balance;
    }
    p {
      margin: 0 0 20px;
      font-size: 13.75px;
      color: var(--text-secondary);
      line-height: 1.58;
      text-wrap: pretty;
      line-break: strict;
      word-break: auto-phrase;
    }
    p:last-child { margin-bottom: 0; }
    .file-card {
      display: flex;
      align-items: center;
      gap: 12px;
      background: var(--bg-elevated);
      border: 1px solid var(--border-subtle);
      padding: 11px 13px;
      border-radius: 12px;
      margin-bottom: 20px;
    }
    .file-icon {
      width: 36px;
      height: 36px;
      border-radius: 9px;
      background: var(--accent-soft);
      color: var(--accent);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .file-details { min-width: 0; flex: 1; }
    .file-name {
      font-weight: 600;
      font-size: 13.5px;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .file-sub {
      display: flex;
      align-items: center;
      gap: 7px;
      margin-top: 2px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11.5px;
      color: var(--text-muted);
    }
    .mime-pill {
      padding: 1px 6px;
      border-radius: 5px;
      background: var(--bg-input);
      border: 1px solid var(--border-subtle);
      color: var(--text-secondary);
      font-weight: 600;
      font-size: 10.5px;
    }
    label {
      display: block;
      font-size: 12.5px;
      font-weight: 600;
      margin-bottom: 7px;
      color: var(--text-primary);
    }
    input[type="password"] {
      width: 100%;
      padding: 10px 13px;
      border-radius: 10px;
      border: 1px solid var(--border-default);
      background: var(--bg-input);
      color: var(--text-primary);
      font-family: inherit;
      font-size: 14px;
      margin-bottom: 14px;
      transition: border-color 150ms ease, box-shadow 150ms ease;
    }
    input[type="password"]::placeholder { color: var(--text-muted); }
    input[type="password"]:focus {
      outline: none;
      border-color: var(--accent);
      box-shadow: var(--focus-ring);
    }
    button[type="submit"] {
      width: 100%;
      padding: 11px 16px;
      border: none;
      border-radius: 10px;
      background: linear-gradient(180deg, #f68b2c 0%, #ea6a12 100%);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24), 0 2px 8px rgba(234, 106, 18, 0.28);
      color: #ffffff;
      font-family: inherit;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
      transition: filter 150ms ease, transform 120ms ease;
    }
    button[type="submit"]:hover { filter: brightness(1.06); }
    button[type="submit"]:active { transform: translateY(0.5px); }
    .error {
      background: var(--danger-soft);
      border: 1px solid var(--danger-border);
      color: var(--danger-text);
      padding: 10px 12px;
      border-radius: 10px;
      font-size: 13px;
      margin-bottom: 15px;
    }
    .footer {
      margin-top: 18px;
      text-align: center;
      font-size: 12px;
      color: var(--text-muted);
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
    <footer class="footer">${escapeHtml(poweredBy)}</footer>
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
  tone?: PageTone;
  activeBadgeText?: string;
}): string {
  const {
    lang,
    siteTitle,
    heading,
    description,
    poweredBy,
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
    tone,
    bodyHtml: `${pillHtml}
      <h1>${escapeHtml(heading)}</h1>
      <p>${escapeHtml(description)}</p>`,
  });
}

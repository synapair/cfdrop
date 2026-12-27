/**
 * The page Cloudflare sends the browser to after sign-in. Depending on where the sign-in started:
 *
 * - `cfdrop login --remote`: shows the code to paste into the terminal.
 * - The web app in the same window (phones, installed app): stores the answer and goes back.
 * - The web app in another window: hands the answer to that window and closes.
 */

import { CLI_STATE_PREFIX } from "../shared/oauth.ts";
import type { Locale } from "../shared/i18n.ts";
import { CALLBACK_TEXT } from "./i18n/callback.ts";
import { PENDING_SIGN_IN_KEY } from "./pending-sign-in.ts";

export interface CallbackPayload {
  code?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** JSON that cannot close the script element it is written into. */
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

const STYLE = `
    :root { color-scheme: light dark; --bg: #ffffff; --surface: #ffffff; --muted: #f6f8fc; --border: #e6e9f2; --text: #0e1330;
            --text-2: #525b7a; --primary: #c2410c; }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #0f1220; --surface: #161a2b; --muted: #1d2236; --border: #292f47; --text: #eceef5; --text-2: #a8aec3; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; padding: 24px;
           background: var(--bg); color: var(--text); font: 15px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
    main { width: 100%; max-width: 440px; padding: 32px 28px; background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
           text-align: center; }
    h1 { margin: 0 0 10px; font-size: 21px; line-height: 1.35; }
    p { margin: 0; color: var(--text-2); overflow-wrap: anywhere; }
    code { display: block; margin: 20px 0 16px; padding: 14px; border: 1px solid var(--border); border-radius: 10px;
           background: var(--muted); font: 13px/1.6 ui-monospace, Menlo, Consolas, monospace; overflow-wrap: anywhere;
           text-align: left; user-select: all; -webkit-user-select: all; }
    button, a { display: inline-block; min-height: 44px; padding: 10px 20px; border: 0; border-radius: 10px;
           background: var(--primary); color: #fff; font: inherit; font-weight: 600; line-height: 24px;
           text-decoration: none; cursor: pointer; }
    a { margin-top: 20px; }
    [hidden] { display: none; }`;

export function renderCallbackPage(payload: CallbackPayload, locale: Locale): string {
  const t = CALLBACK_TEXT[locale];
  const error = payload.code ? "" : payload.errorDescription || payload.error || "";
  const forCli = Boolean(payload.state?.startsWith(CLI_STATE_PREFIX));

  let title = payload.code ? t.doneTitle : t.failedTitle;
  let body = `<p>${escapeHtml(payload.code ? t.doneText : error)}</p>`;
  let script: string;
  if (forCli && payload.code) {
    title = t.codeTitle;
    body = `<p>${escapeHtml(t.codeText)}</p>
    <code id="code">${escapeHtml(`${payload.code}#${payload.state}`)}</code>
    <button id="copy" type="button">${escapeHtml(t.copy)}</button>`;
    script = `
    history.replaceState(null, "", location.pathname);
    document.getElementById("copy").addEventListener("click", async (event) => {
      const code = document.getElementById("code");
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(code.textContent);
        button.textContent = ${scriptJson(t.copied)};
      } catch {
        getSelection().selectAllChildren(code);
      }
    });`;
  } else {
    const message = { type: "cfdrop-oauth-callback", ...payload };
    script = `
    (() => {
      const message = ${scriptJson(message)};
      history.replaceState(null, "", location.pathname);
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(message, location.origin);
        window.close();
        return;
      }
      try {
        const key = ${scriptJson(PENDING_SIGN_IN_KEY)};
        const pending = JSON.parse(localStorage.getItem(key) || "null");
        if (pending && message.state && pending.state === message.state) {
          pending.answer = message.code
            ? { code: message.code }
            : { error: message.errorDescription || message.error || "Authorization failed." };
          localStorage.setItem(key, JSON.stringify(pending));
          const back = new URL(pending.returnTo, location.origin);
          location.replace(back.origin === location.origin ? back.href : "/");
          return;
        }
      } catch {}
      if (message.code) {
        document.getElementById("title").textContent = ${scriptJson(t.lostTitle)};
        document.getElementById("text").textContent = ${scriptJson(t.lostText)};
      }
      document.getElementById("open").hidden = false;
    })();`;
    body = `<p id="text">${escapeHtml(payload.code ? t.doneText : error)}</p>
    <a id="open" href="/" hidden>${escapeHtml(t.open)}</a>`;
  }

  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex" />
  <title>CF Drop</title>
  <style>${STYLE}
  </style>
</head>
<body>
  <main>
    <h1 id="title">${escapeHtml(title)}</h1>
    ${body}
  </main>
  <script>${script}
  </script>
</body>
</html>`;
}

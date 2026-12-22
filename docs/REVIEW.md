# Site review: checkpoints and improvements

Review of the local web UI (`npm run web`), the hosted web app (`src/web/worker.ts`), and the
share pages served by the CF Drop Worker (`src/worker`). Everything was checked in a real browser
(Chromium in the Claude desktop app) and with `curl`, against a sandboxed config directory and
sample upload history. No real Cloudflare account was used, so signed-in flows (actual uploads,
deploys, hosted file list, analytics) are listed under "Not covered".

Date: 2026-12-21. Version: 0.2.1 (unreleased changes included).

## Checkpoints

| # | Area | Checkpoint | Result |
| --- | --- | --- | --- |
| 1 | Load | No console errors on first load (local server) | Pass |
| 2 | Load | No console errors on first load (hosted mode, signed out) | **Fail** (H-3) |
| 3 | Load | JS / CSS size | JS 421 KB (124 KB gzip), CSS 35 KB (7.6 KB gzip). See L-6 |
| 4 | Meta | Title, description, `lang`, favicon, touch icon, theme color | Pass |
| 5 | Meta | Open Graph / Twitter card; absolute `og:image` / `og:url` on hosted | Pass |
| 6 | Headers | Local server: `nosniff`, `X-Frame-Options`, `Referrer-Policy` | Pass (no CSP, M-7) |
| 7 | Headers | Hosted HTML: security headers | **Fail** (H-4) |
| 8 | Headers | Hashed assets cached `immutable`; HTML and unhashed files `no-cache` | Pass |
| 9 | API | Cross-origin `PATCH` / `POST` rejected (403) | Pass |
| 10 | API | Host header validated against DNS rebinding | **Fail** (H-1) |
| 11 | API | Unknown `/api/*` returns JSON 404 | Local **fail** (M-5), hosted pass |
| 12 | API | Malformed JSON returns 400; oversized body returns 413 | **Fail**, both 500 (M-6) |
| 13 | API | Invalid values rejected (`language: "xx"`, worker name, domain) | **Fail** (M-3) |
| 14 | Routing | Path traversal (`/../`, `%2e%2e`, `..%2f`) cannot read files | Pass (falls back to the SPA) |
| 15 | Routing | Tab changes are reflected in the URL; Back/Forward and reload keep the tab | **Fail** (M-1) |
| 16 | Layout | No horizontal overflow at 320 / 375 / 768 / 1024 / 1280 / 1440 px | Pass |
| 17 | Layout | All 7 locales x 3 tabs at 320 and 768 px, no clipped or off-screen text | Pass except URL preview (L-1) |
| 18 | Layout | Phone landscape (812 x 375) | Usable but cramped (L-2) |
| 19 | Layout | Light and dark themes | Pass |
| 20 | Layout | CJK text breaks between phrases | Pass |
| 21 | Upload | Files can be staged via picker; odd names (spaces, `&`, `<`, non-ASCII) display safely | Pass |
| 22 | Upload | Empty (0 B) files | Accepted without notice (L-3) |
| 23 | Upload | Upload button explains why it is disabled when signed out | **Fail** (L-4) |
| 24 | Upload | Custom slug validated while typing | **Fail**, only on submit (M-4) |
| 25 | Upload | Multiple files + custom slug produce valid slugs | **Fail** (H-5) |
| 26 | Upload | Custom expiry date picker blocks past dates | **Fail**, no `min` (L-5) |
| 27 | History | Search, filters, and empty state for "no matches" | **Fail**, wrong empty text (M-2) |
| 28 | History | "Clear History" asks for confirmation | **Fail**, clears at once (H-2) |
| 29 | History | Hosted tab while signed out explains what to do | **Fail** (M-8) |
| 30 | Settings | Invalid input gets inline errors instead of being saved | **Fail** (M-3) |
| 31 | Settings | Copy matches the mode (desktop / local / hosted) | **Fail** (M-9) |
| 32 | A11y | Landmarks: one `header`, one `main`, nav labelled | Pass |
| 33 | A11y | Every control has an accessible name | Mostly; see A-3 |
| 34 | A11y | Visible focus ring on every focusable element | Pass |
| 35 | A11y | Keyboard: radio groups support arrow keys and are one Tab stop | **Fail** (A-2) |
| 36 | A11y | Modals move, trap, and restore focus | **Fail** (A-1) |
| 37 | A11y | Text contrast (WCAG AA) in light and dark | **Fail** on primary buttons (A-4) |
| 38 | A11y | `prefers-reduced-motion` respected | Pass |
| 39 | A11y | Skip link to main content | Missing (A-5) |
| 40 | Share pages | Password, status, expired, 404 pages at 320 px in en / ja | Pass |
| 41 | Share pages | `noindex`, favicon, link preview title | Pass |
| 42 | Share pages | Uploaded HTML / SVG cannot run script on the Worker origin | **Fail** (H-6) |

## Improvements

Priority: **High** = security or data loss, **Medium** = broken or misleading behavior,
**Low** = polish. File references point at the likely place to change.

### Fix status

All items below are fixed except L-6, and were re-checked in the browser (phone, phone
landscape, and desktop) and with `curl` after the fix.

| ID | Fix |
| --- | --- |
| H-1 | Local server answers 421 unless the `Host` is localhost, 127.0.0.1, ::1, or the host it listens on. |
| H-2 | "Clear History" opens a confirm dialog that says hosted files stay online. |
| H-3 | Worker and account lists load only when signed in; errors are caught. |
| H-4 | `run_worker_first` sends every asset through the Worker, which adds security headers, a CSP, and `no-cache` on HTML. |
| H-5 | Multi-file custom slugs use `slugifyFileName()` (spaces and `? # % \ /` become `-`). |
| H-6 | Active content (HTML, SVG, XML, no type) is served with `CSP: sandbox`; PDFs are left out so the browser viewer works. |
| M-1 | Tabs live in the URL hash (`#/history`, `#/settings`); Back/Forward and reload keep the tab. |
| M-2 | "No files match" state with a button that clears search and filter. |
| M-3 | Shared `validateSettingsInput()` runs in the UI, the web adapter, and core (400 with field names). |
| M-4 | Slug and expiry errors show inline with `aria-invalid` (worker name already did). |
| M-5 / M-6 | Unknown `/api/*` is a JSON 404; bad JSON is 400; oversized bodies are 413. |
| M-7 | CSP and security headers on the local server's pages. |
| M-8 | Signed-out hosted tab asks the user to sign in and links to Settings. |
| M-9 | Separate token-storage copy for the hosted app. |
| M-10 | `openExternalUrl` rejects anything but http/https. |
| L-1 | The host shrinks with an ellipsis; the slug stays visible. |
| L-2 | The fixed app shell needs at least 768 x 560; shorter windows scroll the whole page. |
| L-3 | 0 B files get an "Empty file" badge. |
| L-4 | A hint under the Upload button says why it is disabled. |
| L-5 | `min` on the expiry picker. |
| L-6 | **Not done.** The 7 catalogs are a small part of the 129 KB (gzip) bundle; lazy-loading them would add a loading state on every language switch for little gain. |
| L-7 | Page descriptions and tagline rewritten without "BYOA" and "edge". |
| L-8 | Token field opts out of password managers and autocomplete. |
| A-1 | Modal moves focus in, traps Tab, locks page scroll, and returns focus on close. |
| A-2 | Segmented controls have one Tab stop, arrow/Home/End keys, and a group name. |
| A-3 | Row buttons include the file name in their accessible name; the search box has a label. |
| A-4 | Primary fill is `#c2410c` (5.2:1 with white text) in the app and on share pages. |
| A-5 | "Skip to content" link before the header. |

### High

- **H-1. Local web server is open to DNS rebinding.** `src/web/server/index.ts` accepts any
  `Host` header. A request with `Host: evil.example:4180` and `Origin: http://evil.example:4180`
  passed the same-origin check, read `/api/config`, and saved settings (verified: `siteTitle`
  was overwritten). A malicious page can rebind its domain to 127.0.0.1 and drive the API,
  including uploads and deletes with the user's Cloudflare token. Fix: reject requests whose
  `Host` is not `localhost`, `127.0.0.1`, or `[::1]` (with the listening port), before routing.
- **H-2. "Clear History" deletes everything without confirmation.** One click emptied the local
  history; there is no undo. Fix: a confirm modal (or an undo toast) in
  `src/ui/src/views/HistoryView.tsx`.
- **H-3. Unhandled promise rejection in hosted mode.** Signed out, the hosted app logs
  `Uncaught (in promise) Error: Cloudflare Account ID and API Token are required` plus a 400 for
  the worker list. Fix: skip `listWorkers` when `hasCredentials` is false, and catch in the
  refresh helper in `src/ui/src/CfDropApp.tsx`.
- **H-4. Hosted HTML has no security headers.** `ASSETS.fetch` responses go out as-is: no CSP,
  `X-Frame-Options`, `nosniff`, or `Referrer-Policy`. The page holds API tokens in
  `localStorage`, so clickjacking and injected script matter. Fix: add them in
  `withAbsoluteLinkPreview` / the asset branch of `src/web/worker.ts` (the Worker already runs
  for `/`), or ship a `_headers` file in `src/web/public`.
- **H-5. Multi-file upload with a custom slug fails for common file names.**
  `UploadView.tsx` builds `prefix/<fileName>` without encoding, and `normalizeSlug` rejects
  spaces, `?`, `#`, and `%`. A file like `My Report.pdf` fails only after the upload starts.
  Fix: slugify the file name segment (or validate all names before submit).
- **H-6. Uploaded HTML / SVG runs on the Worker origin.** Files are served `inline` with their
  own `Content-Type` and no CSP (`src/worker/index.ts`, around the file response headers). A
  shared `.html` or `.svg` can run script on the same origin as the password unlock forms. Fix:
  send `Content-Security-Policy: sandbox` (and `default-src 'none'`) on file responses, or force
  `attachment` for active types (`text/html`, `image/svg+xml`, `application/xhtml+xml`, XML).

### Medium

- **M-1. No URL routing.** Tabs do not change the URL, so reload always returns to Upload, links
  to Settings or History are impossible, and the browser Back button leaves the app. Fix: sync
  the tab to `location.pathname` (or `#history`) with `history.pushState` and `popstate`.
- **M-2. Wrong empty state for a search with no matches.** Filtering history for text that
  matches nothing shows "No local upload history yet. Upload a file...". Fix: a separate
  "No matches" state with a "Clear filters" button.
- **M-3. Settings accept invalid values.** "Save Settings" stored `Bad Name!!` as the worker
  name, `javascript:alert(1)` as the custom domain, and the API stored `language: "xx"`. Fix:
  validate in `applySettingsPatch` (`src/core/service.ts`) and show inline errors in
  `SettingsView.tsx`. A custom domain should be normalized to `https://host` (today
  `files.example.com` without a scheme produces broken share URLs).
- **M-4. Slug, worker name, and expiry are validated only on submit.** Show the error under the
  field while typing (with `aria-invalid` and `aria-describedby`), and keep the URL preview in
  sync with the normalized value.
- **M-5. Unknown `/api/*` routes return the SPA HTML with 200 on the local server.** Fix: return
  `{"error": ...}` with 404 for any unmatched `/api/` path, as the hosted Worker already does.
- **M-6. Wrong status codes for bad requests.** Malformed JSON and an oversized body both return
  500, and the JSON parser message leaks to the client. Fix: 400 and 413 with a stable message.
- **M-7. No CSP on the local web server.** Add a strict CSP (scripts `'self'` plus a hash for the
  inline theme script).
- **M-8. Hosted tab while signed out says "No hosted files found in this Workers KV
  namespace".** It should say you need to sign in, with the sign-in buttons.
- **M-9. Misleading security copy in hosted mode.** Settings say tokens are stored "on this
  device (0600)", which is true for the desktop app and local server but not for the hosted
  app, where tokens live in browser `localStorage`. Use a per-mode string.
- **M-10. `openExternalUrl` in the web adapter opens any scheme.** `src/web/src/web-adapter.ts`
  calls `window.open(url)` without the `http(s)` check the Electron side has
  (`isSafeExternalUrl`). Reuse that check.

### Low

- **L-1. URL preview hides the slug on phones.** At 320-375 px the preview is truncated at the
  end, so the slug (the part users change) is cut off. Truncate the host in the middle instead,
  or wrap the line.
- **L-2. Phone landscape is cramped.** At 812 x 375 the `md` layout pins the header and scrolls
  only the content area (about 320 px tall). Switch to the fixed shell only when the viewport is
  also tall enough (for example `@media (min-width: 768px) and (min-height: 560px)`).
- **L-3. Empty files are accepted silently.** Warn when a staged file is 0 B.
- **L-4. Disabled upload button gives no reason.** When signed out, add a short hint next to the
  button ("Sign in to upload") or keep it enabled and explain on click.
- **L-5. Custom expiry picker allows past dates.** Set `min` on the `datetime-local` input to now.
- **L-6. Bundle includes all 7 locales.** Lazy-load non-English catalogs to cut first-load JS.
- **L-7. Jargon in the UI.** "BYOA", "Edge", and "KV namespace" appear in page descriptions.
  Plain wording ("Uses your own Cloudflare account") would help first-time users.
- **L-8. API token input may be saved by the browser's password manager.** Add
  `autocomplete="off"` (or `new-password`) to the token field.

### Accessibility

- **A-1. Modals do not manage focus.** `src/ui/src/components/ui/Modal.tsx` closes on Escape but
  does not move focus into the dialog, trap Tab inside it, restore focus on close, or lock
  background scroll. Use the native `<dialog>` element with `showModal()`, or add a focus trap.
- **A-2. Segmented controls are radio groups without arrow keys.** Each option is its own Tab
  stop and the groups have no accessible name. Add roving `tabIndex` with Left/Right arrows in
  `SegmentedControl.tsx`, and `aria-labelledby` pointing at the field label.
- **A-3. Repeated generic names in history rows.** Every row has "Copy URL" and "Open" with the
  same accessible name. Include the file name (for example
  `aria-label="Open quarterly-report.pdf"`). The history search box is named only by its
  placeholder; give it a label.
- **A-4. Primary button contrast is 3.56:1.** White text on `#ea580c` fails WCAG AA (4.5:1) for
  13 px text in both themes. Use a darker fill (for example `#c2410c`, about 5.2:1) or larger,
  bolder text. The orange accent can stay for icons and borders.
- **A-5. No skip link.** Add a "Skip to content" link before the header for keyboard users.

## Not covered

- Real uploads, progress, and result cards; Worker deploy; hosted file list; analytics modal;
  OAuth and device-code sign-in (all need a Cloudflare account and network access).
- The desktop app's share window (460 px) and Finder Quick Actions after the latest rebuild.
- Real mobile browsers (iOS Safari, Android Chrome). Checks used viewport emulation.
- Screen reader output (VoiceOver / NVDA). Checks used the accessibility tree and DOM attributes.

# Second review: packages, native apps, and details

Date: 2026-12-22. Covers the package manifests, the release workflow, the CLI, the web UI (desktop and
phone widths), and the macOS app, viewed as rendered screens in English, German, and Japanese (light
and dark). The Linux and Windows apps were checked by reading the code only.

## Found and fixed

| # | Area | Problem | Fix |
| --- | --- | --- | --- |
| P-1 | Release | Tags v0.2.2 to v0.3.1 were made while `package.json` stayed at 0.2.1, so packages carried the wrong version and npm skipped the release | `npm run bump -- <version>` sets every version; the release workflow stops when the tag differs |
| P-2 | Manifests | Descriptions said "BYOA static file hosting", unlike the app and website; the Homebrew one also started with the product name | One plain description in all manifests, `package.json`, `flake.nix`, and the CLI banner |
| P-3 | Homebrew cask | Every uninstall deleted Finder workflows that the native app no longer creates; the preferences file was left behind | Both are now removed by `zap` only |
| P-4 | winget, nFPM | Publisher written "synapair"; no support link; the documented local nFPM command did not fill in the binary path | Corrected; `expand: true` added |
| P-5 | Docs | Wrong npm package name and Linux package file names in PACKAGING.md; misaligned comments in all READMEs | Corrected; release steps added |
| C-1 | CLI | A missing file or mistyped command printed a raw `ENOENT` error | "File not found: ..." in the chosen language, with a pointer to `--help` |
| W-1 | Web | The arrow in select boxes touched the right border | Own arrow with the same inset as the text |
| W-2 | Web | Buttons beside a field sat 2 px too high; the labels in "Appearance" were not level | Aligned |
| W-3 | Web | The browser tab title stayed English and was the same on every page | Localized page name, then "CF Drop" |
| W-4 | Web | Browser bar color followed the system theme, not the one picked in the app | Follows the app |
| W-5 | Web | The touch icon had transparent corners, which iOS fills in | Artwork fills the square |
| M-1 | macOS | The drop area hint was cut off, or broke inside Japanese words | Wraps between phrases |
| M-2 | macOS | The "BYOA" badge shrank to "B" in German | Hidden when there is no room |
| M-3 | macOS | The expiry date was an unstyled system field and could show the current time | Styled field with a calendar; starts one day ahead |
| M-4 | All apps | Errors in the share window were cut in the middle | They wrap (macOS: up to three lines) |
| M-5 | macOS, Windows | The AUTH_SECRET checkbox was indented when it moved to its own line | Aligned |
| T-1 | Texts | German mixed formal and informal address; "1h" next to "1 Std." (also in Chinese); the token placeholder was cut off | Corrected |
| T-2 | Texts | "file(s)", "Datei(en)", and similar in English, German, Spanish, and French | Reworded, for example "Files selected: 2" |

## Left as is

- Text buttons such as "Refresh" end a few pixels before the card edge: their hover background uses
  that space. This is the same in every app.

## Not covered

- The Windows app has not been compiled and the Linux app has not been run. The `native` CI job does both.
- Sign-in and uploads with a real Cloudflare account, and the macOS `.dmg`.

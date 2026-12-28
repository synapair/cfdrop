# Changelog

All notable changes to **CF Drop** (`cfdrop`) are documented in this file.

## [Unreleased]

## [0.4.3] - 2026-12-28

### Changed
- Dark mode uses a calmer, less saturated navy in every app and on the share pages. Cards are slightly lighter than the background, so they stand out from it.

### Fixed
- **Linux app**: the example text in empty fields is easier to read.

## [0.4.2] - 2026-12-25

### Added
- **Linux app**: `curl -fsSL https://cfdrop.synapair.com/install.sh | sh` installs or updates it on Ubuntu, Debian, Fedora, and openSUSE. It checks the download and waits for running system updates.

### Fixed
- **Linux app**: the text of the sign-in button on the upload page is white again, and the navigation no longer touches the controls next to it. In a narrow window it now shows icons only, so the window can be made as small as intended.
- The app icon has transparent corners on Linux, on Windows, and in the installed web app instead of white ones.
- **macOS app**: the tabs and the other controls in the title bar can be clicked on macOS 26. The system put an invisible view for its scroll effect over them, which 0.4.1 did not account for.
- **macOS app**: a scrolled page no longer shows through the title bar, and the logo keeps its distance from the window buttons on macOS 26.

### Changed
- CI starts the Mac app, clicks in its title bar, and draws its screens.

## [0.4.1] - 2026-12-25

### Fixed
- **macOS app**: the tabs, theme, language, and sign-in controls in the title bar can be clicked again. The area that drags the window was lying over them.
- **Web app on phones**: signing in works in the installed app. It now goes to Cloudflare and back in the same window instead of using a popup, and the app has a web manifest.
- Dropping a file on the upload box in the web UI adds it once instead of twice.
- **Windows app**: the window no longer stays empty below the title bar. Two button styles had the same resource names as two colors, which stopped the app while it built its first screen. Unexpected errors now show a message instead of a blank window, the window fits on small screens, and its close button stays visible at every width. Text in fields lines up with its placeholder, and the AUTH_SECRET option shows its underscore.
- The Homebrew cask no longer prints a deprecation warning about `depends_on macos:`.

### Changed
- **CLI**: `cfdrop login --remote` signs in on machines without a browser: open the link on any device, approve, and paste the code shown there. It replaces `--device`, which Cloudflare refused for CF Drop; the old name still works.
- CI and the release workflow start the Windows app and open its three pages, so a version whose window stays blank is not released.

### Removed
- Device code sign-in in the desktop apps and the web app. They open the browser themselves.

## [0.4.0] - 2026-12-22

### Changed
- The hosted web app answers unknown addresses with status 404, and its `workers.dev` address asks search engines not to list it.
- **Native desktop apps**: the desktop app is now a real native app on every platform, with the same look as before: SwiftUI on macOS, WPF on Windows, and GTK 4 on Linux (`src/native/`). All three use the same TypeScript core as the CLI through a small helper, `cfdrop-host`; colors and icons are generated from the web UI. No local port is opened.
- **Desktop downloads**: macOS `.zip`/`.dmg` (macOS 13 or newer), a Windows installer, and Linux `.deb`/`.rpm`/`.tar.gz` (GTK 4.14 or newer).
- **UI rebuilt on Tailwind CSS v4**: the shared Desktop & Web UI (`src/ui/`) now uses Tailwind utility classes instead of six hand-written stylesheets. Design tokens live in a single `styles/index.css`, and reusable primitives are split into one file per component under `components/ui/` with a `cn()` class-merging helper.
- **Minimal visual design**: flat white/navy surfaces, hairline borders, and the CF Drop orange accent across the app, the Worker share pages, and the OAuth callback page. The theme follows the OS setting and falls back to light.
- **Global-ready UI**: keyboard hints show Cmd on Apple platforms and Ctrl elsewhere, layout uses logical (RTL-safe) spacing, and the font stack covers Latin, CJK, and Hangul.
- **Language order**: English stays first and the other locales are listed alphabetically by code (`de`, `es`, `fr`, `ja`, `ko`, `zh`) in language menus and README links.
- **Documentation**: the README and all six translations now share one structure. Install instructions were corrected (the npm package is `cfdrop-cli`; Scoop needs `scoop bucket add synapair ...`).

### Added
- **Search engine support for the hosted web app**: one URL per language (`/`, `/de/`, `/es/`, `/fr/`, `/ja/`, `/ko/`, `/zh/`) with its own title and description, canonical and `hreflang` links, structured data, `robots.txt`, and `sitemap.xml`. Signed-out visitors see a short introduction to CF Drop under the upload form.
- **Author credit**: a footer under every app page (version, "Made by Synapair", source code link), a "Made by Synapair" link on share pages, "About Synapair" in the desktop Help menu, and author details in the About panel, package metadata, and READMEs.
- **Right-click sharing in the desktop app**: "Share with CF Drop" uploads the selected files right away with the default settings, copies the links, and shows a notification and a small progress window; "Open in CF Drop" stages them in the app. On macOS these are Finder Quick Actions built as small Swift app extensions inside `CF Drop.app`; on Windows, Explorer context menu entries; on Linux, Nautilus/Nemo/Dolphin entries, all registered per user. Files selected together are uploaded as one batch.
- **App icon**: generated from `src/app/packaging/app-icon.svg` with `npm run icons`; the macOS icon follows Apple's icon grid, so macOS 26 no longer shows it on a white backing plate.
- **Link previews for the hosted web app**: Open Graph / Twitter card tags with a 1200x630 preview image (`assets/og-image.png`), favicon, touch icon, and theme color. The Worker fills in absolute `og:image` / `og:url` URLs for whichever domain it is deployed on.
- **Shared links stay out of search engines**: files and pages served by your CF Drop Worker send `X-Robots-Tag: noindex, nofollow`, and the pages carry a favicon and basic link preview tags.
- **Phone layout**: on narrow screens the navigation moves to a bottom tab bar, the header stays on one row, the page scrolls naturally (so mobile browser bars can collapse), cards and modals use tighter spacing, keyboard shortcut hints are hidden on touch devices, and CJK text breaks between phrases. Tablet widths show an icon-only top navigation. Share pages served by the Worker also get phone spacing.
- `npm run format:ui` / `npm run format:ui:check` (Prettier + `prettier-plugin-tailwindcss`) for the UI package.
- `SECURITY.md`, GitHub issue forms (bug report and feature request), and an updated pull request template.

### Security
- **Local web server rejects foreign `Host` headers** (DNS rebinding) with 421, returns JSON errors with proper status codes (400 bad JSON, 404 unknown API route, 413 too large), and sends a CSP plus `nosniff`, `X-Frame-Options`, and `Referrer-Policy` on its pages.
- **Hosted web app pages get the same security headers**: `run_worker_first` routes static assets through the Worker.
- **Uploaded HTML, SVG, and XML are served sandboxed** (`Content-Security-Policy: sandbox`), so they cannot run script on your Worker's origin.
- **Settings are validated** in the UI, the web app, and the core service (account ID, worker and bucket names, custom domain, language); the web app opens only http/https links.

### Fixed
- **Release versions**: `npm run bump -- <version>` updates every version at once, and the release workflow stops when the tag and `package.json` differ.
- **Package descriptions** match the app, and uninstalling the Homebrew cask no longer touches Finder workflows.
- **CLI**: a missing file says "File not found" instead of a raw system error.
- **Details in the apps and web UI**: select arrows, field alignment, page titles, browser bar color, touch icon, cut-off texts, the macOS expiry field, and German wording. See `docs/REVIEW.md`.
- **Multi-file uploads with a custom slug** no longer fail for file names with spaces, `?`, `#`, or `%`.
- **Clear History asks first**, and says that hosted files stay online.
- **Signed out, the app no longer calls the Cloudflare API** (no console errors); the hosted files tab asks you to sign in instead of saying no files were found.
- **Upload form**: slug and expiry errors show inline as you type, the URL preview keeps the slug visible on phones, the expiry picker cannot pick a past date, empty files are flagged, and a hint says why Upload is disabled.
- **History search** with no results says so and offers to clear the search and filter.
- **Tabs are in the URL** (`#/history`, `#/settings`), so Back, Forward, and reload work.
- **Phone landscape** scrolls the whole page instead of pinning the header.
- **Accessibility**: modals trap and restore focus, segmented controls work with arrow keys, list buttons name their file, a skip link was added, and the primary button color is darker (`#c2410c`) to meet WCAG AA contrast.
- Plainer wording: page descriptions, the upload-complete message, the Worker's front page, the sign-in error, the README feature list (all 7 languages), and the contributor docs now say what actually happens instead of using slogans. Token-storage copy is accurate for the hosted app.
- **Settings saved from the desktop or web UI no longer revert** when a project `.cfdroprc.json` defines the same key (for example the display language snapping back to English after a reload). Keys the project file already defines are updated there too; its other keys are left alone.

### Removed
- The Go desktop backend (`src/app/cmd`, `src/app/internal`) and its duplicate Cloudflare, OAuth, and upload implementation. Go is no longer needed to build or test the project.

## [0.2.0] - 2026-12-18

### Changed & Simplified
- **Unified Naming (`CF Drop` / `cfdrop`)**:
  - Unified display name to **`CF Drop`** across the Desktop App (`CF Drop.app`), Web UI, CLI banner, OAuth callback page, Cloudflare Worker edge HTML pages, Linux `.desktop` launcher, and Windows Explorer context menu.
  - Simplified all default resource identifiers from `cfdrop-gateway` / `cfdrop-files` / `cfdrop-meta` to **`cfdrop`** (Worker name, R2 bucket name, Workers KV namespace title, `/_health` service identifier, and `cfdrop_auth` cookie with backwards-compatible `cf_drop_auth` verification).
  - Standardized `CFDROP_*` environment variables (`CFDROP_LANG`, `CFDROP_ACCOUNT_ID`, `CFDROP_API_TOKEN`, `CFDROP_WEB_HOST`, `CFDROP_WEB_PORT`, etc.) while retaining backwards compatibility with `CF_*` / `CF_DROP_*`.
- **Modularized Architecture**:
  - Split monolithic `src/worker/gateway.ts` into focused modules (`src/worker/{index,types,auth,tracker,pages}.ts` and `src/worker/i18n/{en,ja,zh,ko,es,fr,de,index}.ts`) with a pure-ASCII `esbuild` pipeline (`scripts/build-worker.mjs`), removing Node's experimental `stripTypeScriptTypes` warning and source-mutating binary build steps.
  - Modularized `@cfdrop/ui` into reusable components (`Icons`, `Primitives`, `FileVisual`, `CopyButton`, `TopBar`, `Dropzone`, `UploadOptionsForm`, `UploadResultCard`, `DeviceLoginModal`, `StatsModal`) and clean views.
  - Isolated all non-English translations strictly inside `*i18n*` directories (`docs/i18n/`, `src/*/i18n/`) enforced automatically by `npm run verify` (`scripts/verify-repo.mjs`).
- **Refined Visual Design**:
  - Redesigned Desktop & Web UI with ambient radial mesh glow, glassmorphic navigation, instant flash-free dark/light theme initialization, image thumbnail previews, semantic file-category icons, animated copy feedback, Copy Markdown action, summary metric tiles, Rotate `AUTH_SECRET` option, and direct R2 Dashboard onboarding link.
  - Redesigned Cloudflare Worker edge HTML pages (Password Unlock, Root Active, Link Expired, 404, Config Error), OAuth callback page, and squircle app icons (`.icns`, `.ico`, `.png`, `.svg`).

### Added
- **Edge Worker Enhancements**:
  - Conditional `If-None-Match` support returning `304 Not Modified`.
  - Query flag `?dl=1` / `?download=1` to force `Content-Disposition: attachment`.
- **Package Manager Distribution**:
  - Ready-to-publish manifests for **npm** (with OIDC provenance), **Homebrew Formula & Cask**, **Scoop**, **WinGet**, **Arch Linux AUR (`cfdrop-bin`)**, **nFPM (`.deb` / `.rpm` / `.apk`)**, and **Nix (`flake.nix`)**, plus automated hash/version stamping (`scripts/update-package-manifests.mjs`) and `docs/PACKAGING.md`.

### Fixed
- Fixed GitHub Release workflow artifact filename collision where macOS desktop binaries overwrote standalone CLI binaries and invalidated `SHA256SUMS.txt`.
- Added same-origin / `Sec-Fetch-Site` CSRF protection to the local Web UI API server (`src/web/server/index.ts`).
- Fixed Cloudflare KV key listing pagination (`result_info.cursor`) in both TypeScript Core (`src/core/cloudflare-client.ts`) and Go Native backend (`src/app/internal/cloudflare/client.go`).
- Fixed `deleteFile` to clean up `track:event:<slug>:*` keys in KV, tolerate disabled R2 accounts gracefully, and always remove stale entries from local `history.json`.
- Wired CLI `upload` and `delete` to share `~/.config/cfdrop/history.json` with Desktop & Web UI, while keeping test runs isolated via `globalConfigPath`.
- Fixed CLI config persistence losing `storageMode` and `siteTitle`, fixed Worker/R2 name validation rejecting trailing hyphens, fixed `Dropzone` missing hook dependency array, fixed `UploadOptionsForm` custom Worker input disappearing while typing, and fixed broken `install-linux-desktop.sh` build script name.

## [0.1.0] - 2026-12-16

### Added
- Initial BYOA Cloudflare Worker, zero-dependency TypeScript Core SDK, interactive TUI & scriptable CLI, Go + OS WebView native desktop app, local Web UI, 7-language internationalization, and cross-platform standalone CLI binary builder.

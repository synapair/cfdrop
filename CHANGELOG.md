# Changelog

All notable changes to **CF Drop** (`cfdrop`) are documented in this file.

## [Unreleased]

### Changed
- **Desktop app rebuilt on Electron**: `src/app` is now an Electron app whose main process runs the same TypeScript core (`src/core`) as the CLI and the web UI, replacing the Go backend and the hand-written per-OS WebView bindings. The renderer is sandboxed and talks to the main process over a typed IPC contract (`src/app/electron/ipc-contract.ts`); no local HTTP port is opened. Releases now ship `.zip`/`.dmg` (macOS), an NSIS installer (Windows), and `.AppImage`/`.deb` (Linux), built with electron-builder. `npm run dev:app` starts the app with hot reload.
- **UI rebuilt on Tailwind CSS v4**: the shared Desktop & Web UI (`src/ui/`) now uses Tailwind utility classes instead of six hand-written stylesheets. Design tokens live in a single `styles/index.css`, and reusable primitives are split into one file per component under `components/ui/` with a `cn()` class-merging helper.
- **Minimal visual design**: flat white/navy surfaces, hairline borders, and the CF Drop orange accent across the app, the Worker share pages, and the OAuth callback page. The theme follows the OS setting and falls back to light.
- **Global-ready UI**: keyboard hints show Cmd on Apple platforms and Ctrl elsewhere, layout uses logical (RTL-safe) spacing, and the font stack covers Latin, CJK, and Hangul.
- **Language order**: English stays first and the other locales are listed alphabetically by code (`de`, `es`, `fr`, `ja`, `ko`, `zh`) in language menus and README links.
- **Documentation**: the README and all six translations now share one structure. Install instructions were corrected (the npm package is `cfdrop-cli`; Scoop needs `scoop bucket add synapair ...`).

### Added
- **Right-click sharing in the desktop app**: "Share with CF Drop" uploads the selected files right away with the default settings, copies the links, and shows a notification and a small progress window; "Open in CF Drop" stages them in the app. On macOS these are Finder Quick Actions built as small Swift app extensions inside `CF Drop.app`; on Windows, Explorer context menu entries; on Linux, Nautilus/Nemo/Dolphin entries, all registered per user. Files selected together are uploaded as one batch.
- **App icon**: generated from `src/app/packaging/app-icon.svg` with `npm run icons`; the macOS icon follows Apple's icon grid, so macOS 26 no longer shows it on a white backing plate.
- `npm run format:ui` / `npm run format:ui:check` (Prettier + `prettier-plugin-tailwindcss`) for the UI package.
- `SECURITY.md`, GitHub issue forms (bug report and feature request), and an updated pull request template.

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

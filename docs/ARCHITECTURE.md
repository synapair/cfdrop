# Architecture & Security Overview

## Naming Convention

CF Drop has two names:

- **Display Name** (`APP_DISPLAY_NAME`): **`CF Drop`** — used in window titles, HTML pages, UI headers, macOS bundle (`CF Drop.app`), Linux `.desktop` `Name=CF Drop`, Windows Explorer menu, and package display names.
- **Embedded / Technical Identifier** (`APP_NAME`): **`cfdrop`** — used for the npm package, CLI binary, default Cloudflare Worker name, default R2 bucket name, default Workers KV namespace title, `/_health` service field, auth cookie (`cfdrop_auth`), and config directories (`~/.config/cfdrop/`).

Both, and the other defaults, are defined once in [`src/shared/constants.ts`](../src/shared/constants.ts).

## High-Level System Flow

```mermaid
flowchart LR
  subgraph Local["User Machine (CLI / Binary / Desktop App / Web UI)"]
    UI["CLI / TUI (src/cli)\n& Shared React UI (src/ui)"]
    SDK["Core SDK (src/core)\nrun by the CLI, the desktop app helper,\nand the web UI server"]
    Store["Local Config, History & OAuth Store\n(~/.config/cfdrop, chmod 0600)"]
    UI --> SDK
    SDK <--> Store
  end

  subgraph CF["User's Own Cloudflare Account (BYOA)"]
    OAuth["Cloudflare OAuth 2.0\ndash.cloudflare.com/oauth2"]
    API["Cloudflare REST API v4\napi.cloudflare.com"]
    Worker["CF Drop Edge Worker (cfdrop)\n(src/worker/index.ts)"]
    R2["Cloudflare R2 (cfdrop)\n(File Payloads)"]
    KV["Workers KV (cfdrop)\n(Metadata, KV Fallback & Tracker)"]

    SDK -- "PKCE / Device Flow / Refresh" --> OAuth
    SDK -- "Deploy Worker / Put R2 / Put KV" --> API
    API --> Worker
    API --> R2
    API --> KV
    Worker --> KV
    Worker --> R2
  end

  Viewer["Viewer Browser"] -- "HTTPS GET / HEAD / POST" --> Worker
```

## Module Boundaries

| Layer | Directory | Responsibility |
| :--- | :--- | :--- |
| **Shared** | `src/shared/` | Code that runs anywhere (Node.js, browsers, Workers): constants (`constants.ts`), types (`FileMetadata`, `TrackerSummary`), Web Crypto PBKDF2 helpers (`crypto.ts`), MIME & category detection (`mime.ts`), duration/cache parsers (`parse.ts`), locale negotiation (`i18n.ts`), `CfDropAdapter` contract, and shared HTTP+NDJSON client (`http-adapter.ts`). |
| **Edge Worker** | `src/worker/` | The Cloudflare Worker, split into `index.ts` (routing, `ETag`/`304`, `?dl=1`, R2/KV delivery), `auth.ts` (HMAC-SHA256 `cfdrop_auth` cookies), `tracker.ts` (non-blocking KV analytics), `pages.ts` (HTML pages with a CSP and light/dark themes), `types.ts`, and `i18n/{en,ja,zh,ko,es,fr,de,index}.ts`. Bundled via `scripts/build-worker.mjs` into a pure-ASCII ES module (`src/core/generated/worker-bundle.ts`). |
| **Core SDK** | `src/core/` | Upload, deploy, and file management used by every front end (`uploadFile`, `deployGateway`, `listFiles`, `getFileStats`, `deleteFile`, `CloudflareClient` with KV cursor pagination, `oauth.ts`, `config.ts`, `history.ts`, `service.ts`). |
| **CLI / TUI** | `src/cli/` | Terminal front end, split into `commands/` (direct subcommands), `interactive/` (TUI dashboard & wizards), `ui/` (`style.ts`, `render.ts`, `prompts.ts`), and 7-language `i18n/` catalogs. |
| **Shared UI** | `src/ui/` | The React 19 + Tailwind CSS v4 UI of the web UI, and the source of the native apps' colors and icons (`CfDropApp.tsx`). Small, single-purpose primitives in `components/ui/` (`Button`, `Badge`, `Card`, `Field`/`Input`/`Select`, `SegmentedControl`, `Switch`, `Modal`, `Banner`, `EmptyState`, `PageHeader`, `Kbd`, `Spinner`, `StatusDot`), feature components (`TopBar`, `Dropzone`, `UploadOptionsForm`, `UploadResultCard`, `FileVisual`, `CopyButton`, `DeviceLoginModal`, `StatsModal`, `Icons`), views (`UploadView`, `HistoryView`, `SettingsView`), helpers in `lib/` (`cn()` class merger, platform-aware shortcut labels), and one stylesheet (`styles/index.css`) holding the design tokens. |
| **Desktop App** | `src/native/` | Native apps: SwiftUI (`macos/`), WPF (`windows/`), GTK 4 (`linux/`). Each starts `cfdrop-host` (`host/`), a helper that runs `src/core` and prepares everything the screens show; they talk in JSON lines over stdin/stdout (`host/protocol.ts`). Shares `~/.config/cfdrop/` with the CLI. See [`src/native/README.md`](../src/native/README.md). |
| **Previous Desktop App** | `src/app/` | Electron app, kept until the native apps have proven themselves. The main process (`electron/`) runs `src/core` directly and exposes it to the renderer over typed IPC (`ipc-contract.ts` -> `ipc.ts`, through a sandboxed `preload.ts`). The renderer (`src/`) is `@cfdrop/ui` with a `CfDropAdapter` built on that bridge (`desktop-adapter.ts`). Packaged with electron-builder (`electron-builder.yml`). Shares `~/.config/cfdrop/` with the CLI. |
| **Web UI** | `src/web/` | Localhost Web UI server (`server/index.ts` over `node:http` with same-origin CSRF protection) and Vite client sharing `@cfdrop/ui` and `src/core/`. `worker.ts` is the hosted version. Its language URLs, search tags, `robots.txt`, and sitemap come from `seo.ts`; the introduction text is in `i18n/about.ts`. |

## Where to Edit What

| Goal | Primary File(s) |
| :--- | :--- |
| Change canonical names, version, or defaults | `src/shared/constants.ts` |
| Change colors, fonts, or the dark/light palette | `src/ui/src/styles/index.css` (raw palette + Tailwind `@theme` mapping), then `npm run native:design` for the native apps |
| Change shell layout, topbar, or upload grid | `src/ui/src/CfDropApp.tsx`, `src/ui/src/components/TopBar.tsx`, `src/ui/src/views/UploadView.tsx` |
| Change buttons, cards, badges, or form inputs | `src/ui/src/components/ui/*.tsx` (one component per file) |
| Change upload / history / settings screens | `src/ui/src/views/{UploadView,HistoryView,SettingsView}.tsx` |
| Add/change an API call used by the UI | `src/shared/adapter.ts`; web: `src/shared/http-adapter.ts` + `src/web/server/index.ts`; desktop: `src/native/host/{protocol,host}.ts` + `AppModel.swift`, `AppModel.cs`, `model.py` |
| Change desktop window, menu, or OS integration | `src/native/macos/Sources/CFDrop/{AppDelegate,MainMenu,RootView}.swift`, `src/native/windows/{Program,MainWindow}.cs`, `src/native/linux/cfdrop_app/{app,window}.py` |
| Change right-click sharing | `src/native/host/{quick-share,shell-integration,launch-args}.ts`, `ShareView.swift` / `ShareWindow.cs` / `window.py`, `src/native/macos/QuickActions/QuickAction.swift` (Finder) |
| Change the app icon | `src/app/packaging/app-icon.svg`, then `npm run icons` in `src/app` |
| Change a CLI subcommand (`upload`, `deploy`, etc.) | `src/cli/commands/{auth,config,deploy,files}.ts` and `src/cli/index.ts` |
| Change an interactive TUI menu or wizard | `src/cli/interactive/{index,auth,settings,upload,files,gateway}.ts` |
| Change public share pages (password, expired, 404) | `src/worker/pages.ts`, `src/worker/i18n/*.ts` (then run `npm run build:worker`) |
| Update package manager manifests | `packaging/**`, `flake.nix`, `scripts/update-package-manifests.mjs` |

## UI Styling (Tailwind CSS)

The web UI uses one React package (`src/ui/`) styled with Tailwind CSS v4 utility classes.

- **Design tokens** live in `src/ui/src/styles/index.css`. Each theme defines raw CSS variables (`--primary`, `--muted-foreground`, ...), and `@theme inline` maps them to Tailwind colors (`bg-primary`, `text-muted-foreground`, ...). Dark mode follows `<html data-theme="dark">`, set by `ThemeContext`.
- **Primitives** live in `src/ui/src/components/ui/`, one component per file, with variants written as plain class maps. Edit a primitive to change it everywhere.
- **Class merging**: pass extra classes through `className`; `cn()` (`src/ui/src/lib/cn.ts`) resolves conflicts so the caller's classes win.
- **Global by default**: use logical utilities (`ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `text-end`) instead of left/right, never hard-code user-facing text (use `t("...")`), and use `shortcutLabel()` for keyboard hints (Cmd on Apple platforms, Ctrl elsewhere).
- **Formatting**: `npm run format:ui` runs Prettier with `prettier-plugin-tailwindcss`, which keeps class lists in a consistent order.

## Internationalization (i18n) Isolation Rule

All non-English text lives in `*i18n*` paths:

- `src/shared/app-i18n/` (Desktop & Web UI catalogs)
- `src/cli/i18n/` (CLI & TUI catalogs)
- `src/worker/i18n/` (Cloudflare Worker edge HTML catalogs)
- `docs/i18n/` (Localized READMEs)

`npm run verify` (`scripts/verify-repo.mjs`) fails if a Japanese or CJK character appears outside those paths, including in the generated Worker bundle (built with `esbuild` `charset: "ascii"`).

## Storage Schema

### Cloudflare R2 (`FILES_BUCKET`, default bucket: `cfdrop`)
- Object key: `files/<slug>/<originalFileName>`
- Content-Type stored at upload time and served via metadata.

### Cloudflare Workers KV (`META_KV`, default namespace title: `cfdrop`)
| Key Pattern | Value | Notes |
| :--- | :--- | :--- |
| `meta:<slug>` | JSON `FileMetadata` | Contains `storage` (`"r2"` or `"kv"`), `r2Key`, optional `kvBlobKey`, `fileName`, `contentType`, `size`, `cacheControl`, optional `expiresAt`, optional `passwordHash`, `trackingEnabled`. |
| `blob:<slug>` | Binary payload (`Uint8Array`) | Used instead of R2 when R2 is not enabled on the user's account (`<= 25 MiB`). R2 and KV files can sit side by side; `meta.storage` says where each one is. |
| `track:event:<slug>:<ts>-<rand>` | JSON `TrackerEvent` | Per-hit event log with 30-day KV `expirationTtl` (cleaned up explicitly on `deleteFile`). |
| `track:summary:<slug>` | JSON `TrackerSummary` | Aggregated view count, country histogram, and latest 20 accesses. |

## Security Model

- **No servers in between**: Files, passwords, API tokens, and OAuth tokens go only to the Cloudflare API and the user's own Worker.
- **Local Secret Isolation**:
  - OAuth access & refresh tokens are persisted exclusively in `~/.config/cfdrop/oauth-tokens.json` (`chmod 0600`), separate from project `.cfdroprc.json`.
  - When `authMode === "oauth"`, saving config never writes transient OAuth access tokens into project config files.
- **Local Server Hardening**:
  - The desktop app opens no local server port. The app and its helper talk over stdin/stdout, which no other program can reach, and the helper exits with the app. Only `http(s)` links are opened in the browser.
  - The Local Web UI API server (`src/web/server/index.ts`) binds to `127.0.0.1` by default and rejects cross-site `Sec-Fetch-Site` or non-local `Origin` requests with `403 Forbidden` (CSRF). Requests whose `Host` is not localhost or the listen address get `421`, which blocks DNS rebinding. Its pages carry a CSP and `X-Frame-Options: DENY`.
- **Password Protection**:
  - Passwords are hashed client-side using **PBKDF2-SHA256** (`100,000` iterations, 16-byte random salt per file) before being written to KV. Plaintext passwords are never stored.
  - Verified sessions receive an **HMAC-SHA256** signed token using the Worker's `AUTH_SECRET` (`secret_text` binding), set as `cfdrop_auth` (`HttpOnly; SameSite=Lax; Path=/<slug>`, plus `Secure` on HTTPS; legacy `cf_drop_auth` cookies remain accepted).
  - The signed payload binds `{ slug, exp, v: passwordHashFingerprint }`, preventing cross-slug cookie reuse and automatically invalidating old cookies whenever a file's password changes.
  - Password-protected responses **always** enforce `Cache-Control: private, no-store`, `Pragma: no-cache`, and `Vary: Cookie`.
- **HTML Hardening**:
  - Worker auth/status pages escape all dynamic values and send `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.
  - Uploaded files that a browser could run (HTML, SVG, XML, or no content type) are served with `Content-Security-Policy: sandbox`, so their scripts cannot act on the Worker's origin.

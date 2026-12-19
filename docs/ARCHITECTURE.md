# Architecture & Security Overview

## Naming Convention

CF Drop maintains a strict two-form naming model across all modules and package manifests:

- **Display Name** (`APP_DISPLAY_NAME`): **`CF Drop`** — used in window titles, HTML pages, UI headers, macOS bundle (`CF Drop.app`), Linux `.desktop` `Name=CF Drop`, Windows Explorer menu, and package display names.
- **Embedded / Technical Identifier** (`APP_NAME`): **`cfdrop`** — used for the npm package, CLI binary, default Cloudflare Worker name, default R2 bucket name, default Workers KV namespace title, `/_health` service field, auth cookie (`cfdrop_auth`), and config directories (`~/.config/cfdrop/`).

All canonical defaults live in a single source of truth: [`src/shared/constants.ts`](../src/shared/constants.ts).

## High-Level System Flow

```mermaid
flowchart LR
  subgraph Local["User Machine (CLI / Binary / Native App / Web UI)"]
    UI["CLI / TUI (src/cli)\n& Shared React UI (src/ui)"]
    SDK["Core SDK (src/core)\n& Go Backend (src/app/internal)"]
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
| **Shared** | `src/shared/` | Pure, runtime-agnostic constants (`constants.ts`), types (`FileMetadata`, `TrackerSummary`), Web Crypto PBKDF2 helpers (`crypto.ts`), MIME & category detection (`mime.ts`), duration/cache parsers (`parse.ts`), locale negotiation (`i18n.ts`), `CfDropAdapter` contract, and shared HTTP+NDJSON client (`http-adapter.ts`). |
| **Edge Worker** | `src/worker/` | Modular Cloudflare Worker split into `index.ts` (routing, `ETag`/`304`, `?dl=1`, R2/KV delivery), `auth.ts` (HMAC-SHA256 `cfdrop_auth` cookies), `tracker.ts` (non-blocking KV analytics), `pages.ts` (CSP-hardened adaptive dark/light HTML UI), `types.ts`, and `i18n/{en,ja,zh,ko,es,fr,de,index}.ts`. Bundled via `scripts/build-worker.mjs` into pure-ASCII ES modules (`src/core/generated/worker-bundle.ts` & `src/app/internal/assets/gateway.js`). |
| **Core SDK** | `src/core/` | Platform-agnostic orchestration (`uploadFile`, `deployGateway`, `listFiles`, `getFileStats`, `deleteFile`, `CloudflareClient` with KV cursor pagination, `oauth.ts`, `config.ts`, `history.ts`, `service.ts`). |
| **CLI / TUI** | `src/cli/` | Thin presentation layer split into `commands/` (direct subcommands), `interactive/` (TUI dashboard & wizards), `ui/` (`style.ts`, `render.ts`, `prompts.ts`), and 7-language `i18n/` catalogs. |
| **Shared UI** | `src/ui/` | Unified React 19 UI (`CfDropApp.tsx`), focused components (`Icons.tsx`, `Primitives.tsx`, `FileVisual.tsx`, `CopyButton.tsx`, `TopBar.tsx`, `Dropzone.tsx`, `UploadOptionsForm.tsx`, `UploadResultCard.tsx`, `DeviceLoginModal.tsx`, `StatsModal.tsx`), views (`UploadView.tsx`, `HistoryView.tsx`, `SettingsView.tsx`), and 6 design-token stylesheets (`styles/{tokens,layout,components,forms,features,utilities}.css`). |
| **Native Desktop** | `src/app/` | Lightweight Go backend + OS-native WebView shell (`WKWebView` / `WebView2` / `WebKit2GTK`), embedding `gateway.js` & `@cfdrop/ui`, exposing an authenticated `127.0.0.1:0` HTTP+NDJSON+SSE bridge (`internal/server/{bridge,handlers}.go`), and sharing `~/.config/cfdrop/`. |
| **Web UI** | `src/web/` | Localhost Web UI server (`server/index.ts` over `node:http` with same-origin CSRF protection) and Vite client sharing `@cfdrop/ui` and `src/core/`. |

## Where to Edit What

| Goal | Primary File(s) |
| :--- | :--- |
| Change canonical names, version, or defaults | `src/shared/constants.ts`, `src/app/internal/config/config.go` |
| Change colors, fonts, radius, dark/light theme | `src/ui/src/styles/tokens.css` |
| Change shell layout, topbar, or upload grid | `src/ui/src/styles/layout.css`, `src/ui/src/components/TopBar.tsx` |
| Change buttons, cards, badges, or form inputs | `src/ui/src/styles/{components,forms,features}.css`, `src/ui/src/components/Primitives.tsx` |
| Change upload / history / settings screens | `src/ui/src/views/{UploadView,HistoryView,SettingsView}.tsx` |
| Add/change a shared Web + Native API call | `src/shared/adapter.ts`, `src/shared/http-adapter.ts`, `src/web/server/index.ts`, `src/app/internal/server/handlers.go` |
| Change a CLI subcommand (`upload`, `deploy`, etc.) | `src/cli/commands/{auth,config,deploy,files}.ts` and `src/cli/index.ts` |
| Change an interactive TUI menu or wizard | `src/cli/interactive/{index,auth,settings,upload,files,gateway}.ts` |
| Change public share pages (password, expired, 404) | `src/worker/pages.ts`, `src/worker/i18n/*.ts` (then run `npm run build:worker`) |
| Update package manager manifests | `packaging/**`, `flake.nix`, `scripts/update-package-manifests.mjs` |

## Internationalization (i18n) Isolation Rule

All non-English translations live strictly inside `*i18n*` paths:

- `src/shared/app-i18n/` (Desktop & Web UI catalogs)
- `src/cli/i18n/` (CLI & TUI catalogs)
- `src/worker/i18n/` (Cloudflare Worker edge HTML catalogs)
- `docs/i18n/` (Localized READMEs)

`npm run verify` (`scripts/verify-repo.mjs`) enforces that zero Japanese or CJK characters appear anywhere outside `*i18n*` paths—including generated Worker bundles (`esbuild` `charset: "ascii"`).

## Storage Schema

### Cloudflare R2 (`FILES_BUCKET`, default bucket: `cfdrop`)
- Object key: `files/<slug>/<originalFileName>`
- Content-Type stored at upload time and served via metadata.

### Cloudflare Workers KV (`META_KV`, default namespace title: `cfdrop`)
| Key Pattern | Value | Notes |
| :--- | :--- | :--- |
| `meta:<slug>` | JSON `FileMetadata` | Contains `storage` (`"r2"` or `"kv"`), `r2Key`, optional `kvBlobKey`, `fileName`, `contentType`, `size`, `cacheControl`, optional `expiresAt`, optional `passwordHash`, `trackingEnabled`. |
| `blob:<slug>` | Binary payload (`Uint8Array`) | Automatic KV fallback when R2 is not enabled on the user's account (`<= 25 MiB`). Coexists seamlessly with R2-backed files. |
| `track:event:<slug>:<ts>-<rand>` | JSON `TrackerEvent` | Per-hit event log with 30-day KV `expirationTtl` (cleaned up explicitly on `deleteFile`). |
| `track:summary:<slug>` | JSON `TrackerSummary` | Aggregated view count, country histogram, and latest 20 accesses. |

## Security Model

- **Zero External Servers**: Files, passwords, API tokens, and OAuth tokens are never routed through any third-party backend.
- **Local Secret Isolation**:
  - OAuth access & refresh tokens are persisted exclusively in `~/.config/cfdrop/oauth-tokens.json` (`chmod 0600`), separate from project `.cfdroprc.json`.
  - When `authMode === "oauth"`, saving config never writes transient OAuth access tokens into project config files.
- **Local Server Hardening**:
  - The Native Desktop bridge (`src/app/internal/server/bridge.go`) requires a per-launch random `X-cfdrop-Token` header on `/api/*`.
  - The Local Web UI API server (`src/web/server/index.ts`) binds to `127.0.0.1` by default and rejects cross-site `Sec-Fetch-Site` or non-local `Origin` requests with `403 Forbidden` to prevent browser CSRF attacks.
- **Password Protection**:
  - Passwords are hashed client-side using **PBKDF2-SHA256** (`100,000` iterations, 16-byte random salt per file) before being written to KV. Plaintext passwords are never stored.
  - Verified sessions receive an **HMAC-SHA256** signed token using the Worker's `AUTH_SECRET` (`secret_text` binding), set as `cfdrop_auth` (`HttpOnly; SameSite=Lax; Path=/<slug>`, plus `Secure` on HTTPS; legacy `cf_drop_auth` cookies remain accepted).
  - The signed payload binds `{ slug, exp, v: passwordHashFingerprint }`, preventing cross-slug cookie reuse and automatically invalidating old cookies whenever a file's password changes.
  - Password-protected responses **always** enforce `Cache-Control: private, no-store`, `Pragma: no-cache`, and `Vary: Cookie`.
- **HTML Hardening**:
  - Worker auth/status pages escape all dynamic values and send `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.

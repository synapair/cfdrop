# Architecture & Security Overview

## High-Level System Flow

```mermaid
flowchart LR
  subgraph Local["User Machine (CLI / Binary / Native App / Web UI)"]
    UI["CLI / Interactive TUI (src/cli)"]
    SDK["Core SDK (src/core)"]
    Store["Local Config & OAuth Store (chmod 0600)"]
    UI --> SDK
    SDK <--> Store
  end

  subgraph CF["User's Own Cloudflare Account (BYOA)"]
    OAuth["Cloudflare OAuth 2.0\ndash.cloudflare.com/oauth2"]
    API["Cloudflare REST API v4\napi.cloudflare.com"]
    Worker["Gateway Worker\n(src/worker/gateway.ts)"]
    R2["Cloudflare R2\n(File Payloads)"]
    KV["Workers KV\n(Metadata & Tracker)"]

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
| **Shared** | `src/shared/` | Pure, runtime-agnostic types (`FileMetadata`, `TrackerSummary`), Web Crypto PBKDF2 helpers, MIME detection, duration/cache parsers, locale negotiation, `CfDropAdapter` contract, and shared HTTP+NDJSON client (`http-adapter.ts`). |
| **Gateway Worker** | `src/worker/` | Self-contained Cloudflare Workers ES module (zero runtime imports) handling KV lookup, expiration, password auth cookies, R2 streaming, and non-blocking analytics. |
| **Core SDK** | `src/core/` | Platform-agnostic orchestration (`uploadFile`, `deployGateway`, `listFiles`, `getFileStats`, `deleteFile`, `CloudflareClient`, `oauth.ts`, `config.ts`, `service.ts`). Emits progress events via callbacks and accepts `Uint8Array` directly. |
| **CLI / TUI** | `src/cli/` | Thin presentation layer split into `commands/` (direct subcommands), `interactive/` (TUI dashboard & wizards), `ui/` (`style.ts`, `render.ts`, `prompts.ts`), and 7-language `i18n/` catalogs. |
| **Shared UI** | `src/ui/` | Unified React 19 UI (`CfDropApp.tsx`, `components/`, `views/`, `hooks/`, `context/`) and modular stylesheets under `src/ui/src/styles/` (`tokens.css`, `layout.css`, `components.css`, `forms.css`, `features.css`, `utilities.css`). |
| **Native Desktop** | `src/app/` | Lightweight Go backend + OS-native WebView shell (`WKWebView` / `WebView2` / `WebKitGTK`), embedding the built Gateway Worker & `@cfdrop/ui` bundle, exposing an authenticated `127.0.0.1:0` HTTP+NDJSON+SSE bridge (`internal/server/{bridge,handlers}.go`), config/token/history storage (`internal/config/`), and single-instance file forwarding while sharing `~/.config/cfdrop/`. |
| **Web UI** | `src/web/` | Localhost Web GUI server (`server/index.ts` over Node `node:http`) and Vite client sharing `@cfdrop/ui` and `src/core/`. |

## Where to Edit What

| Goal | Primary File(s) |
| :--- | :--- |
| Change colors, fonts, radius, dark/light theme | `src/ui/src/styles/tokens.css` |
| Change shell layout, topbar, or upload grid | `src/ui/src/styles/layout.css`, `src/ui/src/components/TopBar.tsx` |
| Change buttons, cards, badges, or form inputs | `src/ui/src/styles/components.css`, `src/ui/src/styles/forms.css`, `src/ui/src/components/Primitives.tsx` |
| Change upload / history / settings screens | `src/ui/src/views/{UploadView,HistoryView,SettingsView}.tsx` |
| Change global shortcuts, paste, or window drag-and-drop | `src/ui/src/hooks/useWindowFileHandlers.ts` |
| Add/change a shared Web + Native API call | `src/shared/adapter.ts`, `src/shared/http-adapter.ts`, `src/web/server/index.ts`, `src/app/internal/server/handlers.go` |
| Change a CLI subcommand (`upload`, `deploy`, etc.) | `src/cli/commands/{auth,config,deploy,files}.ts` and `src/cli/index.ts` |
| Change an interactive TUI menu or wizard | `src/cli/interactive/{index,auth,settings,upload,files,gateway}.ts` |
| Change terminal colors, boxes, or prompts | `src/cli/ui/{style,render,prompts}.ts` |
| Change public share pages (password, expired, 404) | `src/worker/gateway.ts` (then run `cfdrop deploy` or `npm run build:app`) |

## Storage Schema

### Cloudflare R2 (`FILES_BUCKET`)
- Object key: `files/<slug>/<originalFileName>`
- Content-Type stored at upload time and served via metadata.
- MVP uses Cloudflare REST API object upload (single-request limit: 300 MB) so only one OAuth session or API Token is required. For >300 MB files, an S3 SigV4 multipart adapter can be added to `CloudflareClient`.

### Cloudflare Workers KV (`META_KV`)
| Key Pattern | Value | Notes |
| :--- | :--- | :--- |
| `meta:<slug>` | JSON `FileMetadata` | Contains `storage` (`"r2"` or `"kv"`), `r2Key`, optional `kvBlobKey`, `fileName`, `contentType`, `size`, `cacheControl`, optional `expiresAt`, optional `passwordHash`, `trackingEnabled`. |
| `blob:<slug>` | Binary payload (`Uint8Array`) | Used automatically in KV fallback mode when R2 is not enabled on the user's account (`<= 25 MiB`). Coexists seamlessly with R2-backed files. |
| `track:event:<slug>:<ts>-<rand>` | JSON `TrackerEvent` | Collision-free per-hit event log with 30-day KV `expirationTtl`. |
| `track:summary:<slug>` | JSON `TrackerSummary` | Best-effort aggregated view count, country histogram, and latest 20 accesses. For high-concurrency analytics, swap `recordAccess` to Cloudflare Analytics Engine or D1. |

## Security Model

- **Zero External Servers**: Files, passwords, API tokens, and OAuth tokens are never routed through any third-party backend.
- **Local Secret Isolation**:
  - OAuth access & refresh tokens are persisted exclusively in `~/.config/cfdrop/oauth-tokens.json` (`chmod 0600`), separate from project `.cfdroprc.json`.
  - When `authMode === "oauth"`, saving config never writes transient OAuth access tokens into project config files.
- **Password Protection**:
  - Passwords are hashed client-side using **PBKDF2-SHA256** (`100,000` iterations, 16-byte random salt per file) before being written to KV. Plaintext passwords are never stored.
  - Verified sessions receive an **HMAC-SHA256** signed token using the Worker's `AUTH_SECRET` (`secret_text` binding), set as `HttpOnly; SameSite=Lax; Path=/<slug>` (+ `Secure` on HTTPS).
  - The signed payload binds `{ slug, exp, v: passwordHashFingerprint }`, preventing cross-slug cookie reuse and automatically invalidating old cookies whenever a file's password is changed.
  - Password-protected responses **always** enforce `Cache-Control: private, no-store`, `Pragma: no-cache`, and `Vary: Cookie` to prevent CDN or proxy caching.
- **HTML Hardening**:
  - Gateway auth/status pages escape all dynamic values and send `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.

<div align="center">

# cfdrop

**BYOA (Bring Your Own Account) Static File Hosting & Sharing on Cloudflare Workers + R2 + Workers KV**

Zero external servers · Zero runtime dependencies · Interactive TUI & Scriptable CLI · Lightweight Native App & Web UI

**English** | [日本語](./docs/README.ja.md) | [简体中文](./docs/README.zh.md) | [한국어](./docs/README.ko.md) | [Español](./docs/README.es.md) | [Français](./docs/README.fr.md) | [Deutsch](./docs/README.de.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](./LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## Why cfdrop?

`cfdrop` lets you upload local static files directly into **your own Cloudflare account** and instantly share them via a public URL—without entrusting your files, API tokens, or OAuth sessions to any third-party hosting service.

- **100% BYOA & Zero-Friction Storage**: Automatically provisions Workers KV, R2, and deploys its own Gateway Worker directly to your Cloudflare account via the Cloudflare REST API. **Even if R2 is not enabled yet** (e.g. free Cloudflare account without a billing method), `cfdrop` seamlessly falls back to **Workers KV storage** for files up to 25 MB—and upgrades automatically to R2 once enabled!
- **Cloudflare OAuth 2.0 Built-in**: Sign in with `cfdrop login` (Browser + PKCE) or `cfdrop login --device` (for SSH / OrbStack VMs / containers) with silent token refresh and automatic Account ID discovery—or use a static API token for CI/CD.
- **Crafted Interactive TUI + Fast CLI**: Run `cfdrop` with no arguments to configure settings after launch, upload files via wizard (with terminal drag-and-drop path cleanup), browse hosted files, inspect country bar-chart analytics, and manage your Gateway Worker.
- **Lightweight Native App & Web UI**: Ready-to-run native desktop executables (~7–8 MB Go + OS WebView) for macOS, Linux, and Windows, plus a local Web GUI (`npm run web`).
- **Rich Edge Delivery Features**:
  - **Expiration**: Link TTLs (`1h`, `24h`, `7d`, or ISO-8601 datetime) serving a clean expired page once elapsed.
  - **Password Protection**: Client-side salted **PBKDF2-SHA256** hashing, HMAC-SHA256 signed `HttpOnly` cookies bound to slug & password fingerprint, and enforced `Cache-Control: private, no-store`.
  - **Cache Control**: Presets (`no-store`, `1h`, `1d`, `7d`, `30d`), integer seconds, or raw `Cache-Control` headers.
  - **Lightweight Access Tracker**: Non-blocking (`ctx.waitUntil`) access logging to KV (timestamp, country/region, User-Agent, Referer) with CLI bar charts.
- **Multi-Language (i18n)**: English default (`en`) plus **Japanese (`ja`), Simplified Chinese (`zh`), Korean (`ko`), Spanish (`es`), French (`fr`), and German (`de`)** across the CLI, Native App, Web UI, and Gateway Worker HTML pages (`Accept-Language`).
- **Modular Core SDK**: Business logic in `src/core/` is cleanly decoupled from the CLI so native apps or Web UIs can import and reuse it directly.

---

## Quick Start

### Option A: Prebuilt Native App Binaries (Directly in Repo)

Ready-to-run native desktop binaries (~7–8 MB) are organized by OS & architecture at the repository root:

- **macOS (Apple Silicon)**: [`darwin-arm64/cfdrop`](./darwin-arm64/) (`cfdrop` binary & `cfdrop.app`)
- **macOS (Intel)**: [`darwin-x64/cfdrop`](./darwin-x64/)
- **Linux (x86_64)**: [`linux-amd64/cfdrop`](./linux-amd64/)
- **Linux (ARM64)**: [`linux-arm64/cfdrop`](./linux-arm64/)
- **Windows (x64)**: [`windows-amd64/cfdrop.exe`](./windows-amd64/)
- **Windows (ARM64)**: [`windows-arm64/cfdrop.exe`](./windows-arm64/)

```bash
# Example on macOS (Apple Silicon)
open ./darwin-arm64/cfdrop.app
# or run from terminal
./darwin-arm64/cfdrop
```

> Standalone CLI binaries (macOS / Linux / Windows) can also be downloaded from **GitHub Releases** or built locally via `npm run build:bin` (outputs to `dist/bin/`).

### Option B: Run from Source (Node.js >= 22.18)

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install
npm start
```

> Launching `cfdrop` with **no arguments** opens the interactive dashboard where you can sign in via OAuth, configure resources, test Cloudflare permissions, change display language, and upload files immediately.

---

## Authentication

### 1. Cloudflare OAuth 2.0 (Recommended)

`cfdrop` ships with a preconfigured Cloudflare OAuth Client ID (`bb129fa485d56e71cbb9cec02abfdf03`) and scoped permissions:

- `workers-scripts.edit` · `workers-scripts.admin` · `workers-kv-storage.write` · `workers-r2-bucket-item.write` · `workers-r2.write`
- `account-settings.read` · `user-details.read` · `offline_access`

```bash
# Local machine (Browser + PKCE on http://127.0.0.1:8976/oauth/callback)
cfdrop login

# SSH / Linux VM / Docker / Headless (Device Authorization Grant)
cfdrop login --device

# Inspect current auth session / revoke & logout
cfdrop whoami
cfdrop logout
```

- OAuth tokens are stored exclusively in `~/.config/cfdrop/oauth-tokens.json` (`chmod 0600`)—never in project config files.
- Expiring access tokens are automatically refreshed silently before Cloudflare API requests.
- To use your own Cloudflare Self-Managed OAuth Client, pass `--client-id <id>`, set `CF_OAUTH_CLIENT_ID`, or configure `oauth.clientId` in your config file.

### 2. Static Cloudflare API Token (CI/CD & Automation)

Create a Custom Token in **Cloudflare Dashboard → My Profile → API Tokens** with:

| Scope | Resource | Permission |
| :--- | :--- | :--- |
| Account | **Workers Scripts** | **Edit** |
| Account | **Workers KV Storage** | **Edit** |
| Account | **Workers R2 Storage** | **Edit** |

Set environment variables or create a config file (see [`examples/cfdrop.config.json`](./examples/cfdrop.config.json)):

```bash
export CF_ACCOUNT_ID="your_cloudflare_account_id"
export CF_API_TOKEN="your_cloudflare_api_token"
```

Configuration precedence (highest to lowest):
1. CLI flags (`--worker`, `--lang`, `--client-id`)
2. Environment variables (`CF_ACCOUNT_ID`, `CF_API_TOKEN`, `CF_WORKER_NAME`, `CF_R2_BUCKET`, `CF_KV_NAMESPACE_ID`, `CF_CUSTOM_DOMAIN`, `CF_DROP_LANG`, `CF_OAUTH_*`)
3. Project config (`.cfdroprc.json` or `cfdrop.config.json`)
4. Global config (`~/.config/cfdrop/config.json`)
5. Built-in defaults

---

## CLI Reference

```bash
# Interactive dashboard (configure, upload, manage files, switch language)
cfdrop

# Auth & setup
cfdrop login [--device] [--client-id <id>] [--no-browser]
cfdrop logout
cfdrop whoami
cfdrop setup
cfdrop config [show | init --global]

# Upload files (Gateway Worker, KV, and R2 are auto-provisioned on first upload)
cfdrop upload ./report.pdf
cfdrop ./image.png                                        # shorthand
cfdrop upload ./proposal.pdf \
  --worker my-drop \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# Manage files & analytics
cfdrop list [--json]
cfdrop stats q4/proposal.pdf [--json]
cfdrop delete q4/proposal.pdf

# Gateway Worker operations
cfdrop deploy [--worker <name>] [--rotate-secret]
cfdrop deploy --emit-worker ./gateway.js
```

### Multi-Language Support

Default language is **English (`en`)**. Supported locales: `en`, `ja`, `zh`, `ko`, `es`, `fr`, `de`.

- Switch live inside the interactive menu (**🌐 Language**) or Native/Web UI without restarting.
- Override per command with `--lang ja` or `CF_DROP_LANG=ja`.
- The deployed Gateway Worker automatically renders its password, expired, and 404 pages in the visitor's browser language via `Accept-Language` (falling back to `DEFAULT_LANG`, default `en`).

---

## Programmatic Core SDK

See [`examples/sdk-usage.ts`](./examples/sdk-usage.ts) for a complete runnable script:

```ts
import { loadConfig, uploadFile } from "cfdrop";

const config = await loadConfig({ overrides: { workerName: "my-drop" } });
const result = await uploadFile(config, {
  fileName: "hello.txt",
  content: new TextEncoder().encode("Hello from GUI!"),
  cache: "1d",
  expires: "7d",
  password: "optional-password",
  track: true,
  onProgress: (ev) => console.log(ev.step, ev.message),
});

console.log(result.publicUrl);
```

---

## Native Desktop App & Web UI

`src/app` provides a fast, lightweight native desktop client (~7–8 MB single binary with zero Chromium/Node runtime overhead) built with a Go core backend and each OS's built-in WebView:

- **macOS (`arm64` / `x64`)**: Cocoa + `WKWebView` packaged as `cfdrop.app` (`cfdrop` binary, custom app icon, hiddenInset titlebar, Dock/Finder drag-and-drop & "Open With")
- **Windows (`amd64` / `arm64`)**: Win32 + `WebView2` (`CGO_ENABLED=0`, Explorer drag-and-drop, DPI manifest & HKCU Explorer context-menu script in `src/app/packaging/windows/`)
- **Linux (`amd64` / `arm64`)**: GTK3 + `WebKitGTK` (`text/uri-list` drop & `.desktop` launcher installer in `src/app/packaging/linux/`)

```bash
npm run app             # Build and launch the native desktop app
npm run build:app       # Build native binary + macOS cfdrop.app -> src/app/dist/
npm run web             # Launch the local Web GUI server
```

---

## Project Structure

```text
cfdrop/
├── .github/workflows/          # CI (Node 22/24) & tag-based 5-OS binary Release
├── darwin-arm64/               # macOS Apple Silicon native binary & cfdrop.app
├── darwin-x64/                 # macOS Intel native binary
├── linux-amd64/                # Linux x86_64 native binary
├── linux-arm64/                # Linux ARM64 native binary
├── windows-amd64/              # Windows x64 native executable
├── windows-arm64/              # Windows ARM64 native executable
├── docs/
│   ├── ARCHITECTURE.md         # Architecture, KV/R2 schema & security model
│   └── README.{ja,zh,ko,es,fr,de}.md
├── examples/
│   ├── cfdrop.config.json      # Sample configuration file
│   └── sdk-usage.ts            # Core SDK integration example
├── scripts/
│   └── build-binaries.mjs      # Cross-OS standalone CLI executable builder (Bun)
├── src/
│   ├── cli/                    # Interactive TUI, CLI commands, 7-language catalogs
│   ├── app/                    # Lightweight native desktop app (Go + OS WebView + Vite UI)
│   ├── web/                    # Local Web GUI & Node API server
│   ├── ui/                     # Shared React UI, CSS theme tokens, and 7-language views
│   ├── core/                   # Cloudflare API client, OAuth 2.0, deployer, uploader
│   ├── shared/                 # Runtime-agnostic types, crypto, mime, parsers, i18n
│   └── worker/                 # Self-contained Cloudflare Gateway Worker
└── tests/                      # Unit & end-to-end test suites (`node --test`)
```

For architectural details, KV/R2 storage schemas, and security design, see [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

---

## Development & Building

```bash
npm run typecheck:all  # Strict TypeScript check across root, UI, Web, and App
npm test               # Run Node.js unit & integration tests
npm run test:app       # Run native Go backend & HTTP bridge unit tests
npm run build:all      # Build CLI, Web, and Native app
npm run build:bin      # Cross-compile standalone CLI binaries -> dist/bin/ + SHA256SUMS.txt
```

Contributions are welcome—please read [`CONTRIBUTING.md`](./CONTRIBUTING.md) first.

## License

[MIT](./LICENSE)

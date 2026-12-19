<div align="center">

<img src="./src/app/packaging/app-icon.svg" width="84" height="84" alt="CF Drop" />

# CF Drop

**BYOA (Bring Your Own Account) Static File Hosting & Sharing on Cloudflare Workers + R2 + Workers KV**

Zero external servers · Zero runtime dependencies · Interactive TUI & Scriptable CLI · Lightweight Native App & Web UI

**English** | [Japanese (JA)](./docs/i18n/README.ja.md) | [Chinese (ZH)](./docs/i18n/README.zh.md) | [Korean (KO)](./docs/i18n/README.ko.md) | [Spanish (ES)](./docs/i18n/README.es.md) | [French (FR)](./docs/i18n/README.fr.md) | [German (DE)](./docs/i18n/README.de.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](./LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## Why CF Drop?

**CF Drop** (CLI & package name: `cfdrop`) lets you upload local static files directly into **your own Cloudflare account** and instantly share them via a public URL—without entrusting your files, API tokens, or OAuth sessions to any third-party hosting service.

- **100% BYOA & Zero-Friction Storage**: Automatically provisions Workers KV (default: `cfdrop`), R2 (default: `cfdrop`), and deploys its Edge Worker (default: `cfdrop`) directly to your Cloudflare account via the Cloudflare REST API. **Even if R2 is not enabled yet** (e.g. a free Cloudflare account without a payment method), `cfdrop` seamlessly falls back to **Workers KV storage** for files up to 25 MB—and upgrades automatically to R2 once enabled.
- **Cloudflare OAuth 2.0 Built-in**: Sign in with `cfdrop login` (Browser + PKCE) or `cfdrop login --device` (for SSH / OrbStack VMs / containers) with silent token refresh and automatic Account ID discovery—or use a static API token for CI/CD.
- **Crafted Interactive TUI + Fast CLI**: Run `cfdrop` with no arguments to configure settings after launch, upload files via wizard (with terminal drag-and-drop path cleanup), browse hosted files, inspect country bar-chart analytics, and manage your Worker.
- **Lightweight Native Desktop App & Web UI**: Single-binary native desktop apps (~7–8 MB Go + OS WebView, zero Chromium overhead) for macOS (`CF Drop.app`), Linux, and Windows, plus a local Web UI (`npm run web`) sharing `~/.config/cfdrop/history.json` with the CLI.
- **Rich Edge Delivery Features**:
  - **Expiration**: Link TTLs (`1h`, `24h`, `7d`, or ISO-8601 datetime) serving a refined localized expired page once elapsed.
  - **Password Protection**: Client-side salted **PBKDF2-SHA256** hashing, HMAC-SHA256 signed `HttpOnly` cookies (`cfdrop_auth`) bound to slug & password fingerprint, and enforced `Cache-Control: private, no-store`.
  - **Cache Control & Conditional Requests**: Presets (`no-store`, `1h`, `1d`, `7d`, `30d`), integer seconds, raw `Cache-Control` directives, `ETag` + `If-None-Match` (`304 Not Modified`), and `?dl=1` forced attachment downloads.
  - **Lightweight Access Tracker**: Non-blocking (`ctx.waitUntil`) access logging to KV (timestamp, country/region, User-Agent, Referer) with CLI & UI country breakdowns.
- **7-Language Internationalization (i18n)**: English default (`en`) plus **Japanese (`ja`), Simplified Chinese (`zh`), Korean (`ko`), Spanish (`es`), French (`fr`), and German (`de`)** across the CLI, Native App, Web UI, and Edge Worker HTML pages (`Accept-Language`).

---

## Installation

### Package Managers

```bash
# npm / npx (Node.js >= 22.18)
npx cfdrop
npm install -g cfdrop

# Homebrew (macOS & Linux CLI / macOS CF Drop.app)
brew install synapair/tap/cfdrop
brew install --cask synapair/tap/cfdrop

# Windows (Scoop / WinGet)
scoop install cfdrop
winget install synapair.cfdrop

# Arch Linux (AUR)
yay -S cfdrop-bin

# Nix / NixOS
nix run github:synapair/cfdrop
nix profile install github:synapair/cfdrop
```

### Linux Packages (`.deb` / `.rpm` / `.apk`) & Standalone Binaries

Prebuilt standalone CLI executables (`cfdrop-{darwin,linux,windows}-*`), native desktop binaries (`cfdrop-app-*`, `CF Drop.app`), and Linux `.deb`, `.rpm`, and `.apk` packages are published on [**GitHub Releases**](https://github.com/synapair/cfdrop/releases) with `SHA256SUMS.txt`.

### Run from Source (Node.js >= 22.18)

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

Create a Custom Token in **Cloudflare Dashboard -> My Profile -> API Tokens** with:

| Scope | Resource | Permission |
| :--- | :--- | :--- |
| Account | **Workers Scripts** | **Edit** |
| Account | **Workers KV Storage** | **Edit** |
| Account | **Workers R2 Storage** | **Edit** |

Set environment variables or create a config file (see [`examples/cfdrop.config.json`](./examples/cfdrop.config.json)):

```bash
export CFDROP_ACCOUNT_ID="your_cloudflare_account_id"
export CFDROP_API_TOKEN="your_cloudflare_api_token"
```

Configuration precedence (highest to lowest):
1. CLI flags (`--worker`, `--lang`, `--storage`, `--client-id`)
2. Environment variables (`CFDROP_ACCOUNT_ID` / `CF_ACCOUNT_ID`, `CFDROP_API_TOKEN` / `CF_API_TOKEN`, `CFDROP_WORKER_NAME`, `CFDROP_R2_BUCKET`, `CFDROP_KV_NAMESPACE_ID`, `CFDROP_CUSTOM_DOMAIN`, `CFDROP_LANG`, `CF_OAUTH_*`)
3. Project config (`.cfdroprc.json` or `cfdrop.config.json`)
4. Global config (`~/.config/cfdrop/config.json`)
5. Built-in defaults (`workerName: "cfdrop"`, `r2BucketName: "cfdrop"`, `kvNamespaceTitle: "cfdrop"`, `siteTitle: "CF Drop"`)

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

# Upload files (Worker, KV, and R2 are auto-provisioned on first upload)
cfdrop upload ./report.pdf
cfdrop ./image.png                                        # shorthand
cfdrop upload ./proposal.pdf \
  --worker cfdrop \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# Manage files & analytics
cfdrop list [--json]
cfdrop stats q4/proposal.pdf [--json]
cfdrop delete q4/proposal.pdf

# Edge Worker operations
cfdrop deploy [--worker <name>] [--rotate-secret]
cfdrop deploy --emit-worker ./cfdrop-worker.js
```

### Multi-Language Support

Default language is **English (`en`)**. Supported locales: `en`, `ja`, `zh`, `ko`, `es`, `fr`, `de`.

- Switch live inside the interactive menu (**Language**) or Native/Web UI without restarting.
- Override per command with `--lang ja` or `CFDROP_LANG=ja`.
- The deployed Worker automatically renders its password, expired, root status, and 404 pages in the visitor's browser language via `Accept-Language` (falling back to `DEFAULT_LANG`, default `en`).

---

## Programmatic Core SDK

See [`examples/sdk-usage.ts`](./examples/sdk-usage.ts) for a complete runnable script:

```ts
import { loadConfig, uploadFile } from "cfdrop";

const config = await loadConfig();
const result = await uploadFile(config, {
  fileName: "hello.txt",
  content: new TextEncoder().encode("Hello from CF Drop!"),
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

`src/app` provides a fast, lightweight native desktop client (~7–8 MB single binary) built with a Go backend and each operating system's built-in WebView:

- **macOS (`arm64` / `x64`)**: Cocoa + `WKWebView` packaged as `CF Drop.app` (`cfdrop` binary, custom icon, hiddenInset titlebar, Dock/Finder drag-and-drop & "Open With")
- **Windows (`x64` / `arm64`)**: Win32 + `WebView2` (`CGO_ENABLED=0`, Explorer drag-and-drop, DPI manifest & HKCU `"Upload with CF Drop"` context-menu installer in `src/app/packaging/windows/`)
- **Linux (`x64` / `arm64`)**: GTK3 + `WebKit2GTK` (`text/uri-list` drop & `cfdrop.desktop` launcher installer in `src/app/packaging/linux/`)

```bash
npm run app             # Build and launch the native desktop app
npm run build:app       # Build native binary + macOS "CF Drop.app" -> src/app/dist/
npm run web             # Launch the local Web UI server (http://127.0.0.1:4173)
```

---

## Project Structure

```text
cfdrop/
├── .github/workflows/          # CI & multi-platform Release / package automation
├── assets/                     # Project SVG mark
├── docs/
│   ├── ARCHITECTURE.md         # Module boundaries, KV/R2 schema & security model
│   ├── PACKAGING.md            # Publishing guide for npm, Brew, Scoop, WinGet, AUR, Nix, nFPM
│   └── i18n/                   # Localized READMEs (ja, zh, ko, es, fr, de)
├── examples/                   # Sample config & Core SDK usage script
├── packaging/                  # Homebrew, Scoop, WinGet, AUR, and nFPM manifests
├── scripts/
│   ├── build-worker.mjs        # Bundles modular Worker TS -> pure-ASCII ES module
│   ├── build-binaries.mjs      # Cross-OS standalone CLI binaries & tar.gz/zip archives
│   ├── update-package-manifests.mjs
│   └── verify-repo.mjs         # Automated i18n isolation, naming & version parity audit
├── src/
│   ├── shared/                 # Unified constants, types, crypto, MIME, parsers, i18n
│   ├── worker/                 # Modular Cloudflare Worker (index, auth, tracker, pages, i18n/)
│   ├── core/                   # Cloudflare API v4 client, OAuth 2.0, deployer, uploader, history
│   ├── cli/                    # Interactive TUI, CLI commands, and 7-language catalogs
│   ├── ui/                     # Shared React 19 components, views & design-token stylesheets
│   ├── web/                    # Local Web UI & hardened Node API server
│   └── app/                    # Lightweight native desktop app (Go + OS WebView)
├── flake.nix                   # Nix / NixOS flake package & devShell
└── tests/                      # Unit, integration & packaging test suites (`node --test`)
```

For architectural details, KV/R2 storage schemas, and security design, see [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md). For package manager distribution details, see [`docs/PACKAGING.md`](./docs/PACKAGING.md).

---

## Development & Building

```bash
npm run check          # Repo hygiene audit + workspace TypeScript check + Node & Go tests
npm run build:all      # Build Worker bundle, CLI/SDK, Web UI, and Native Desktop App
npm run build:bin      # Cross-compile standalone CLI binaries -> dist/bin/ + SHA256SUMS.txt
```

Contributions are welcome—please read [`CONTRIBUTING.md`](./CONTRIBUTING.md) first.

## License

[MIT](./LICENSE)

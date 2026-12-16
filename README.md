<div align="center">

# cf-drop

**BYOA (Bring Your Own Account) Static File Hosting & Sharing on Cloudflare Workers + R2 + Workers KV**

Zero external servers · Zero runtime dependencies · Interactive TUI & Scriptable CLI · Single-file cross-OS binaries

**English** | [日本語](./docs/README.ja.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](./LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## Why cf-drop?

`cf-drop` lets you upload local static files directly into **your own Cloudflare account** and instantly share them via a public URL—without entrusting your files, API tokens, or OAuth sessions to any third-party hosting service.

- **100% BYOA & Self-Contained**: Automatically provisions Workers KV, R2, and deploys its own Gateway Worker directly to your Cloudflare account via the Cloudflare REST API.
- **Cloudflare OAuth 2.0 Built-in**: Sign in with `cf-drop login` (Browser + PKCE) or `cf-drop login --device` (for SSH / OrbStack VMs / containers) with silent token refresh and automatic Account ID discovery—or use a static API token for CI/CD.
- **Crafted Interactive TUI + Fast CLI**: Run `cf-drop` with no arguments to configure settings after launch, upload files via wizard (with terminal drag-and-drop path cleanup), browse hosted files, inspect country bar-chart analytics, and manage your Gateway Worker.
- **Rich Edge Delivery Features**:
  - **Expiration**: Link TTLs (`1h`, `24h`, `7d`, or ISO-8601 datetime) serving a clean expired page once elapsed.
  - **Password Protection**: Client-side salted **PBKDF2-SHA256** hashing, HMAC-SHA256 signed `HttpOnly` cookies bound to slug & password fingerprint, and enforced `Cache-Control: private, no-store`.
  - **Cache Control**: Presets (`no-store`, `1h`, `1d`, `7d`, `30d`), integer seconds, or raw `Cache-Control` headers.
  - **Lightweight Access Tracker**: Non-blocking (`ctx.waitUntil`) access logging to KV (timestamp, country/region, User-Agent, Referer) with CLI bar charts.
- **Multi-Language (i18n)**: English default (`en`) plus **Japanese (`ja`), Simplified Chinese (`zh`), Korean (`ko`), Spanish (`es`), French (`fr`), and German (`de`)** across both the CLI and the Gateway Worker HTML pages (`Accept-Language`).
- **Modular Core SDK**: Business logic in `src/core/` is cleanly decoupled from the CLI so Electron, Tauri, or Web UIs can import and reuse it directly.

---

## Quick Start

### Option A: Standalone Binary (No Node.js Required)

Download the binary for your OS from **GitHub Releases** (or build locally via `npm run build:bin`):

- macOS (Apple Silicon): `cf-drop-darwin-arm64`
- macOS (Intel): `cf-drop-darwin-x64`
- Linux (x86_64): `cf-drop-linux-x64`
- Linux (ARM64): `cf-drop-linux-arm64`
- Windows (x64): `cf-drop-windows-x64.exe`

```bash
chmod +x cf-drop-darwin-arm64
./cf-drop-darwin-arm64
```

### Option B: Run from Source (Node.js >= 22.18)

```bash
git clone https://github.com/<your-username>/cf-drop.git
cd cf-drop
npm install
npm start
```

> Launching `cf-drop` with **no arguments** opens the interactive dashboard where you can sign in via OAuth, configure resources, test Cloudflare permissions, change display language, and upload files immediately.

---

## Authentication

### 1. Cloudflare OAuth 2.0 (Recommended)

`cf-drop` ships with a preconfigured Cloudflare OAuth Client ID (`bb129fa485d56e71cbb9cec02abfdf03`) and scoped permissions:

- `workers-scripts.edit` · `workers-kv-storage.write` · `workers-r2-bucket-item.write` · `workers-r2.write`
- `account-settings.read` · `user-details.read` · `offline_access`

```bash
# Local machine (Browser + PKCE on http://127.0.0.1:8976/oauth/callback)
cf-drop login

# SSH / Linux VM / Docker / Headless (Device Authorization Grant)
cf-drop login --device

# Inspect current auth session / revoke & logout
cf-drop whoami
cf-drop logout
```

- OAuth tokens are stored exclusively in `~/.config/cf-drop/oauth-tokens.json` (`chmod 0600`)—never in project config files.
- Expiring access tokens are automatically refreshed silently before Cloudflare API requests.
- To use your own Cloudflare Self-Managed OAuth Client, pass `--client-id <id>`, set `CF_OAUTH_CLIENT_ID`, or configure `oauth.clientId` in your config file.

### 2. Static Cloudflare API Token (CI/CD & Automation)

Create a Custom Token in **Cloudflare Dashboard → My Profile → API Tokens** with:

| Scope | Resource | Permission |
| :--- | :--- | :--- |
| Account | **Workers Scripts** | **Edit** |
| Account | **Workers KV Storage** | **Edit** |
| Account | **Workers R2 Storage** | **Edit** |

Set environment variables or create a config file (see [`examples/cf-drop.config.json`](./examples/cf-drop.config.json)):

```bash
export CF_ACCOUNT_ID="your_cloudflare_account_id"
export CF_API_TOKEN="your_cloudflare_api_token"
```

Configuration precedence (highest to lowest):
1. CLI flags (`--worker`, `--lang`, `--client-id`)
2. Environment variables (`CF_ACCOUNT_ID`, `CF_API_TOKEN`, `CF_WORKER_NAME`, `CF_R2_BUCKET`, `CF_KV_NAMESPACE_ID`, `CF_CUSTOM_DOMAIN`, `CF_DROP_LANG`, `CF_OAUTH_*`)
3. Project config (`.cf-droprc.json` or `cf-drop.config.json`)
4. Global config (`~/.config/cf-drop/config.json`)
5. Built-in defaults

---

## CLI Reference

```bash
# Interactive dashboard (configure, upload, manage files, switch language)
cf-drop

# Auth & setup
cf-drop login [--device] [--client-id <id>] [--no-browser]
cf-drop logout
cf-drop whoami
cf-drop setup
cf-drop config [show | init --global]

# Upload files (Gateway Worker, KV, and R2 are auto-provisioned on first upload)
cf-drop upload ./report.pdf
cf-drop ./image.png                                        # shorthand
cf-drop upload ./proposal.pdf \
  --worker my-drop \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# Manage files & analytics
cf-drop list [--json]
cf-drop stats q4/proposal.pdf [--json]
cf-drop delete q4/proposal.pdf

# Gateway Worker operations
cf-drop deploy [--worker <name>] [--rotate-secret]
cf-drop deploy --emit-worker ./gateway.js
```

### Multi-Language Support

Default language is **English (`en`)**. Supported locales: `en`, `ja`, `zh`, `ko`, `es`, `fr`, `de`.

- Switch live inside the interactive menu (**🌐 Language**) without restarting.
- Override per command with `--lang ja` or `CF_DROP_LANG=ja`.
- The deployed Gateway Worker automatically renders its password, expired, and 404 pages in the visitor's browser language via `Accept-Language` (falling back to `DEFAULT_LANG`, default `en`).

---

## Programmatic Core SDK (GUI / Web UI Integration)

See [`examples/sdk-usage.ts`](./examples/sdk-usage.ts) for a complete runnable script:

```ts
import { loadConfig, uploadFile } from "cf-drop";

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

## Project Structure

```text
cf-drop/
├── .github/workflows/          # CI (Node 22/24) & tag-based 5-OS binary Release
├── docs/
│   ├── ARCHITECTURE.md         # Architecture, KV/R2 schema & security model
│   └── README.ja.md            # Japanese documentation
├── examples/
│   ├── cf-drop.config.json     # Sample configuration file
│   └── sdk-usage.ts            # Core SDK integration example
├── scripts/
│   └── build-binaries.mjs      # Cross-OS single-file executable builder (Bun)
├── src/
│   ├── shared/                 # Runtime-agnostic types, crypto, mime, parsers, i18n
│   ├── worker/                 # Self-contained Cloudflare Gateway Worker
│   ├── core/                   # Cloudflare API client, OAuth 2.0, deployer, uploader
│   └── cli/                    # Interactive TUI, CLI commands, 7-language catalogs
└── tests/                      # Unit & end-to-end test suites (`node --test`)
```

For architectural details, KV/R2 storage schemas, and security design, see [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

---

## Development & Building

```bash
npm run typecheck      # Strict TypeScript check (`tsc --noEmit`)
npm test               # Run all unit & integration tests (30 tests)
npm run build          # Compile TypeScript -> dist/ (JS + .d.ts)
npm run build:bin      # Cross-compile standalone binaries -> dist/bin/ + SHA256SUMS.txt
```

Contributions are welcome—please read [`CONTRIBUTING.md`](./CONTRIBUTING.md) first.

## License

[MIT](./LICENSE)

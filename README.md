<div align="center">

<img src="./src/app/packaging/app-icon.svg" width="84" height="84" alt="CF Drop logo" />

# CF Drop

**Share files from your own Cloudflare account in seconds.**

CF Drop uploads files to Cloudflare Workers, R2, and Workers KV in **your** account and gives you a public link.<br />
Your files stay in your account, and you sign in with the Cloudflare account you already have. Comes as a CLI, an interactive TUI, a desktop app, and a local web UI. Or [use it in your browser](https://cfdrop.synapair.com/) without installing anything.

[![npm](https://img.shields.io/npm/v/cfdrop-cli?color=f47d20&label=npm)](https://www.npmjs.com/package/cfdrop-cli)
[![CI](https://github.com/synapair/cfdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/synapair/cfdrop/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/synapair/cfdrop?color=f47d20)](https://github.com/synapair/cfdrop/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](https://nodejs.org/)

**English** · [German](./docs/i18n/README.de.md) · [Spanish](./docs/i18n/README.es.md) · [French](./docs/i18n/README.fr.md) · [Japanese](./docs/i18n/README.ja.md) · [Korean](./docs/i18n/README.ko.md) · [Chinese (Simplified)](./docs/i18n/README.zh.md)

</div>

---

## Contents

- [Features](#features)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Authentication](#authentication)
- [CLI usage](#cli-usage)
- [Desktop app and web UI](#desktop-app-and-web-ui)
- [Configuration](#configuration)
- [Programmatic SDK](#programmatic-sdk)
- [Languages](#languages)
- [Development](#development)
- [Contributing](#contributing)
- [Security](#security)
- [Author](#author)
- [License](#license)

## Features

Your files go to a Worker, an R2 bucket, and a KV namespace that CF Drop sets up in your own Cloudflare account (all named `cfdrop` by default). Uploads go straight from your machine to the Cloudflare API, so nobody else ever holds your files or tokens.

- **No R2 yet? That's fine.** Without R2 (for example, on a free account with no payment method), files up to 25 MB are stored in Workers KV. Once you enable R2, new uploads use it automatically.
- **Links on your terms.** Set an expiry (`1h`, `24h`, `7d`, or an ISO 8601 date), add a password, or count views and visitor countries.

Also included:

- Sign-in with Cloudflare OAuth in the browser (PKCE), or with a pasted code in SSH sessions, VMs, and containers. A scoped API token works for CI.
- A CLI, an interactive TUI, a desktop app (macOS, Windows, Linux), and a local web UI, sharing one config and upload history.
- English, German, Spanish, French, Japanese, Korean, and Simplified Chinese, including the pages people see when they open your links.
- Under the hood: salted PBKDF2-SHA256 with signed `HttpOnly` cookies, `Cache-Control` presets, `ETag` / `304`, `?dl=1` for forced downloads, and view tracking that runs after the response (`ctx.waitUntil`).

## Installation

| Method | Command |
| :--- | :--- |
| npm (Node.js 22.18 or later) | `npm install -g cfdrop-cli` |
| Run once without installing | `npx cfdrop-cli` |
| Homebrew CLI (macOS, Linux) | `brew install synapair/tap/cfdrop` |
| Homebrew desktop app (macOS) | `brew install --cask synapair/tap/cfdrop` |
| Desktop app (Linux: Ubuntu, Debian, Fedora, openSUSE) | `curl -fsSL https://cfdrop.synapair.com/install.sh \| sh` |
| Scoop (Windows) | `scoop bucket add synapair https://github.com/synapair/scoop-bucket`<br />`scoop install synapair/cfdrop` |
| Nix | `nix run github:synapair/cfdrop` |

The npm package is named `cfdrop-cli` and installs the `cfdrop` command.

Prebuilt binaries for macOS, Linux, and Windows, the desktop app, and Linux `.deb` / `.rpm` / `.apk` packages are attached to every [GitHub release](https://github.com/synapair/cfdrop/releases) together with `SHA256SUMS.txt`.

## Quick start

```bash
cfdrop login              # sign in to Cloudflare in your browser
cfdrop ./report.pdf       # upload a file; the public URL is printed and copied
```

The first upload creates the Worker, the KV namespace, and the R2 bucket (if R2 is enabled) for you.

Run `cfdrop` with no arguments to open the interactive dashboard. From there you can sign in, change settings and language, upload files, browse hosted files, and view access stats.

## Authentication

### Cloudflare OAuth (recommended)

```bash
cfdrop login              # browser sign-in (PKCE, callback on http://127.0.0.1:8976)
cfdrop login --remote     # approve on any device and paste a code, for SSH sessions, VMs, and containers
cfdrop whoami             # show the current session
cfdrop logout             # revoke tokens and sign out
```

CF Drop uses a public OAuth client with these scopes: `workers-scripts.edit`, `workers-scripts.admin`, `workers-kv-storage.write`, `workers-r2-bucket-item.write`, `workers-r2.write`, `account-settings.read`, `user-details.read`, and `offline_access`.

Tokens are stored only in `~/.config/cfdrop/oauth-tokens.json` (mode `0600`), never in project files. To use your own OAuth client, pass `--client-id <id>` or set `CF_OAUTH_CLIENT_ID`.

### API token (CI and automation)

Create a custom token under **Cloudflare dashboard → My Profile → API Tokens** with these account permissions:

| Permission | Access |
| :--- | :--- |
| Workers Scripts | Edit |
| Workers KV Storage | Edit |
| Workers R2 Storage | Edit |

Then set:

```bash
export CFDROP_ACCOUNT_ID="your-account-id"
export CFDROP_API_TOKEN="your-api-token"
```

## CLI usage

```bash
# Upload
cfdrop upload ./proposal.pdf \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# Manage hosted files
cfdrop list [--json]
cfdrop stats q4/proposal.pdf [--json]
cfdrop delete q4/proposal.pdf

# Worker
cfdrop deploy [--worker <name>] [--rotate-secret]
cfdrop deploy --emit-worker ./cfdrop-worker.js

# Setup
cfdrop setup
cfdrop config [show | init --global]
```

Run `cfdrop --help` to see every command and option.

## Desktop app and web UI

The desktop app is native on each platform (SwiftUI on macOS, WPF on Windows, GTK 4 on Linux) and runs the same TypeScript core as the CLI, so an upload works the same way from either.

| Platform | Details |
| :--- | :--- |
| macOS (arm64, x64) | `CF Drop.app` (`.zip` or `.dmg`). Finder Quick Actions, drag and drop onto the window or the Dock, and "Open With". |
| Windows (x64, arm64) | Installer (`-setup.exe`). Explorer context menu entries. |
| Linux (x64, arm64) | `.deb`, `.rpm`, or `.tar.gz`; needs GTK 4.14 or newer (Ubuntu 24.04, Debian 13, Fedora 40). Menu entries for Nautilus (GNOME), Nemo (Cinnamon), and Dolphin (KDE). |

### Share from the right-click menu

After the first launch, CF Drop adds two entries to your file manager's right-click menu:

- **Share with CF Drop** uploads the selected files right away with your default settings, copies the links to the clipboard, and shows a notification. A small window shows progress and the links.
- **Open in CF Drop** opens the files in the app so you can set an expiry, a password, or a custom URL first.

Where to find them: Finder > right-click > **Quick Actions** on macOS; Explorer > right-click (on Windows 11, under **Show more options**); Nautilus > right-click > **Scripts**, or directly in the Nemo and Dolphin menus on Linux. The entries follow the app's language (on macOS, the system language).

### Run from source

```bash
npm run native:mac -- --run   # build and launch the desktop app (macOS)
npm run web                   # start the local web UI on http://127.0.0.1:4173
```

## Configuration

Settings are resolved in this order (highest priority first):

1. CLI flags such as `--worker`, `--storage`, `--lang`, and `--client-id`
2. Environment variables such as `CFDROP_ACCOUNT_ID`, `CFDROP_API_TOKEN`, `CFDROP_WORKER_NAME`, `CFDROP_R2_BUCKET`, `CFDROP_CUSTOM_DOMAIN`, and `CFDROP_LANG`
3. Project config: `.cfdroprc.json` or `cfdrop.config.json` (see [`examples/cfdrop.config.json`](./examples/cfdrop.config.json))
4. Global config: `~/.config/cfdrop/config.json`
5. Defaults: Worker, R2 bucket, and KV namespace named `cfdrop`; site title `CF Drop`

## Programmatic SDK

```ts
import { loadConfig, uploadFile } from "cfdrop-cli";

const config = await loadConfig();
const result = await uploadFile(config, {
  fileName: "hello.txt",
  content: new TextEncoder().encode("Hello from CF Drop!"),
  expires: "7d",
});

console.log(result.publicUrl);
```

See [`examples/sdk-usage.ts`](./examples/sdk-usage.ts) for a complete example.

## Languages

English is the default. Supported locales: `en`, `de`, `es`, `fr`, `ja`, `ko`, `zh` (Simplified Chinese).

- Change the language in the dashboard, the desktop app, or the web UI without restarting.
- Override it for one command with `--lang <code>` or `CFDROP_LANG=<code>`.
- Pages that visitors see (password, expired, not found) follow the visitor's browser language (`Accept-Language`).

To add a language, see [Adding a new language](./CONTRIBUTING.md#adding-a-new-language-i18n).

## Development

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install

npm start             # run the CLI from source
npm run dev:web       # web UI with live reload
npm run check         # repository audit, type checks, and tests
npm run build:all     # Worker bundle, CLI/SDK, web UI, and desktop app
```

The project layout, storage schema, and security model are described in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md). Release packaging is described in [`docs/PACKAGING.md`](./docs/PACKAGING.md).

## Contributing

Bug reports, ideas, and pull requests are welcome. Please read [`CONTRIBUTING.md`](./CONTRIBUTING.md) before opening a pull request.

## Security

Please do not report vulnerabilities in public issues. See [`SECURITY.md`](./SECURITY.md) for how to report them privately.

## Author

CF Drop is made by [Synapair](https://synapair.com).

## License

[MIT](./LICENSE)

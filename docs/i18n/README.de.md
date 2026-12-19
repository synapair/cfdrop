<div align="center">

# CF Drop

**BYOA (Bring Your Own Account) Static File Hosting & Sharing auf Basis von Cloudflare Workers + R2 + Workers KV**

Keine externen Server · Keine Laufzeitabhängigkeiten · Interaktive TUI & CLI · Schlanke Native App & Web UI

[English](../../README.md) | [日本語](./README.ja.md) | [简体中文](./README.zh.md) | [한국어](./README.ko.md) | [Español](./README.es.md) | [Français](./README.fr.md) | **Deutsch**

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](../../LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## Warum CF Drop?

Mit **CF Drop** (CLI- und Paketname: `cfdrop`) laden Sie lokale statische Dateien direkt in **Ihr eigenes Cloudflare-Konto** hoch und teilen sie sofort über eine öffentliche URL – ohne Dateien, API-Tokens oder OAuth-Sitzungen Drittanbietern anzuvertrauen.

- **100 % BYOA & nahtloser Speicher**: Richtet Workers KV (`cfdrop`), R2 (`cfdrop`) und den Worker (`cfdrop`) automatisch über die Cloudflare REST API ein. **Auch ohne aktiviertes R2** weicht `cfdrop` automatisch auf **Workers KV** (bis 25 MB) aus und wechselt nach R2-Aktivierung nahtlos zu R2.
- **Cloudflare OAuth 2.0 integriert**: Anmeldung per `cfdrop login` (Browser + PKCE) oder `cfdrop login --device` (für SSH / VMs / Container) inklusive automatischer Token-Aktualisierung oder statischem API-Token für CI/CD.
- **Interaktive TUI + schnelle CLI**: Starten Sie `cfdrop` ohne Argumente für das interaktive Dashboard, geführte Uploads, Dateiverwaltung, Länderstatistiken und Worker-Deployment.
- **Schlanke Native App & Web UI**: Native Desktop-Programme (~7–8 MB, Go + OS-WebView) für macOS (`CF Drop.app`), Linux und Windows sowie eine lokale Web-UI (`npm run web`).
- **Edge-Funktionen**: Ablaufzeiten (`1h`, `24h`, `7d`, ISO-8601), Passwortschutz mit clientseitigem **PBKDF2-SHA256** + HMAC-SHA256-signierten `HttpOnly`-Cookies (`cfdrop_auth`), `If-None-Match` (`304 Not Modified`), `?dl=1`-Download, Cache-Control-Steuerung und nicht-blockierendes Zugriffs-Tracking (`ctx.waitUntil`).
- **7 Sprachen (i18n)**: Standardmäßig Englisch (`en`), dazu **Japanisch (`ja`), Chinesisch vereinfacht (`zh`), Koreanisch (`ko`), Spanisch (`es`), Französisch (`fr`) und Deutsch (`de`)**.

---

## Schnellstart

### Paketmanager

```bash
npx cfdrop
npm install -g cfdrop
brew install synapair/tap/cfdrop
brew install --cask synapair/tap/cfdrop
scoop install cfdrop
winget install synapair.cfdrop
yay -S cfdrop-bin
nix run github:synapair/cfdrop
```

### Vorgefertigte Binaries & Quellcode

Eigenständige CLI-Binaries und Desktop-Apps stehen unter [**GitHub Releases**](https://github.com/synapair/cfdrop/releases) bereit, oder direkt aus dem Quellcode:

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install
npm start
```

---

## Authentifizierung & CLI-Referenz

```bash
cfdrop login [--device]                 # OAuth 2.0 Anmeldung
cfdrop logout / cfdrop whoami           # Abmelden / Aktuelle Sitzung
cfdrop upload ./report.pdf              # Datei hochladen
cfdrop upload ./proposal.pdf --slug q4/proposal.pdf --cache 7d --expires 24h --password "secret" --track
cfdrop list [--json]                    # Dateien auflisten
cfdrop stats <slug> [--json]            # Zugriffsstatistiken
cfdrop delete <slug>                    # Datei löschen
cfdrop deploy [--rotate-secret]         # Worker deployen
```

Umgebungsvariablen: `CFDROP_ACCOUNT_ID` (oder `CF_ACCOUNT_ID`), `CFDROP_API_TOKEN` (oder `CF_API_TOKEN`), `CFDROP_LANG`. Priorität: CLI-Flags > Umgebungsvariablen > `.cfdroprc.json` / `cfdrop.config.json` > `~/.config/cfdrop/config.json` > Standardwerte (`cfdrop`).

---

## Entwicklung & Build

```bash
npm run check          # Repository-Prüfung + TypeScript-Check + Node- & Go-Tests
npm run build:all      # Worker, CLI, Web und Native App bauen
npm run build:bin      # Eigenständige CLI-Binaries bauen -> dist/bin/
```

Weitere Details finden Sie in [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) und [`docs/PACKAGING.md`](../PACKAGING.md).

## Lizenz

[MIT](../../LICENSE)

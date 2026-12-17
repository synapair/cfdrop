<div align="center">

# cfdrop

**BYOA (Bring Your Own Account) Static File Hosting & Sharing auf Basis von Cloudflare Workers + R2 + Workers KV**

Keine externen Server · Keine Laufzeitabhängigkeiten · Interaktive TUI & CLI · Schlanke Native App & Web UI

[English](../README.md) | [日本語](./README.ja.md) | [简体中文](./README.zh.md) | [한국어](./README.ko.md) | [Español](./README.es.md) | [Français](./README.fr.md) | **Deutsch**

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](../LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## Warum cfdrop?

Mit `cfdrop` laden Sie lokale statische Dateien direkt in **Ihr eigenes Cloudflare-Konto** hoch und teilen sie sofort über eine öffentliche URL – ohne Dateien, API-Tokens oder OAuth-Sitzungen Drittanbietern anzuvertrauen.

- **100 % BYOA & nahtloser Speicher**: Richtet Workers KV, R2 und den Gateway Worker automatisch über die Cloudflare REST API ein. **Auch ohne aktiviertes R2** weicht `cfdrop` automatisch auf **Workers KV** (bis 25 MB) aus und wechselt nach R2-Aktivierung nahtlos zu R2.
- **Cloudflare OAuth 2.0 integriert**: Anmeldung per `cfdrop login` (Browser + PKCE) oder `cfdrop login --device` (für SSH / VMs / Container) inklusive automatischer Token-Aktualisierung oder statischem API-Token für CI/CD.
- **Interaktive TUI + schnelle CLI**: Starten Sie `cfdrop` ohne Argumente für das interaktive Dashboard, geführte Uploads, Dateiverwaltung, Länderstatistiken und Worker-Deployment.
- **Schlanke Native App & Web UI**: Vorgefertigte native Desktop-Programme (~7–8 MB, Go + OS-WebView) für macOS, Linux und Windows direkt im Repository-Stammverzeichnis sowie eine lokale Web-GUI (`npm run web`).
- **Edge-Funktionen**: Ablaufzeiten (`1h`, `24h`, `7d`, ISO-8601), Passwortschutz mit clientseitigem **PBKDF2-SHA256** + HMAC-SHA256-signierten `HttpOnly`-Cookies, Cache-Control-Steuerung und nicht-blockierendes Zugriffs-Tracking (`ctx.waitUntil`).
- **7 Sprachen (i18n)**: Standardmäßig Englisch (`en`), dazu **Japanisch (`ja`), Chinesisch vereinfacht (`zh`), Koreanisch (`ko`), Spanisch (`es`), Französisch (`fr`) und Deutsch (`de`)**.

---

## Schnellstart

### Option A: Vorgefertigte Native Apps (im Repository-Stammverzeichnis)

- **macOS (Apple Silicon)**: [`darwin-arm64/cfdrop`](../darwin-arm64/) (`cfdrop` & `cfdrop.app`)
- **macOS (Intel)**: [`darwin-x64/cfdrop`](../darwin-x64/)
- **Linux (x86_64)**: [`linux-amd64/cfdrop`](../linux-amd64/)
- **Linux (ARM64)**: [`linux-arm64/cfdrop`](../linux-arm64/)
- **Windows (x64)**: [`windows-amd64/cfdrop.exe`](../windows-amd64/)
- **Windows (ARM64)**: [`windows-arm64/cfdrop.exe`](../windows-arm64/)

```bash
# Beispiel unter macOS (Apple Silicon)
open ./darwin-arm64/cfdrop.app
# oder im Terminal
./darwin-arm64/cfdrop
```

> Eigenständige CLI-Binaries stehen unter **GitHub Releases** bereit oder lassen sich lokal mit `npm run build:bin` (`dist/bin/`) erstellen.

### Option B: Aus dem Quellcode starten (Node.js >= 22.18)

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
cfdrop deploy [--rotate-secret]         # Gateway Worker deployen
```

Umgebungsvariablen: `CF_ACCOUNT_ID`, `CF_API_TOKEN`. Priorität: CLI-Flags > Umgebungsvariablen > `.cfdroprc.json` / `cfdrop.config.json` > `~/.config/cfdrop/config.json` > Standardwerte.

---

## Projektstruktur

```text
cfdrop/
├── .github/workflows/          # CI (Node 22/24) & Multi-OS-Release-Workflow
├── darwin-arm64/               # macOS Apple Silicon Native Binary & cfdrop.app
├── darwin-x64/                 # macOS Intel Native Binary
├── linux-amd64/                # Linux x86_64 Native Binary
├── linux-arm64/                # Linux ARM64 Native Binary
├── windows-amd64/              # Windows x64 Native Binary
├── windows-arm64/              # Windows ARM64 Native Binary
├── docs/                       # Architektur & 7-sprachige READMEs
├── examples/                   # Beispielkonfiguration & Core-SDK-Beispiel
├── scripts/                    # Plattformübergreifender CLI-Binary-Builder (Bun)
├── src/
│   ├── cli/                    # Interaktive TUI, CLI & 7-Sprachen-Kataloge
│   ├── app/                    # Schlanke Native Desktop App (Go + WebView)
│   ├── web/                    # Lokale Web-GUI & Node-API-Server
│   ├── ui/                     # Gemeinsame React UI & Theme-Tokens
│   ├── core/                   # Cloudflare API, OAuth, Deploy, Uploader
│   ├── shared/                 # Typen, Krypto, MIME, Parser, i18n
│   └── worker/                 # Cloudflare Gateway Worker
└── tests/                      # Unit- & End-to-End-Tests
```

## Entwicklung & Build

```bash
npm run typecheck:all  # Strikte TypeScript-Prüfung über alle Workspaces
npm test               # Node.js-Tests ausführen
npm run test:app       # Native Go-Backend-Tests ausführen
npm run build:all      # CLI, Web und Native App bauen
npm run build:bin      # Eigenständige CLI-Binaries bauen -> dist/bin/
```

## Lizenz

[MIT](../LICENSE)

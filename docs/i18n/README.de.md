<div align="center">

<img src="../../src/app/packaging/app-icon.svg" width="84" height="84" alt="CF Drop Logo" />

# CF Drop

**Dateien in Sekunden aus dem eigenen Cloudflare-Konto teilen.**

CF Drop lädt Dateien in Cloudflare Workers, R2 und Workers KV in **Ihrem** Konto hoch und liefert einen öffentlichen Link.<br />
Ihre Dateien bleiben in Ihrem Konto, und Sie melden sich mit dem Cloudflare-Konto an, das Sie schon haben. Verfügbar als CLI, interaktive TUI, Desktop-App und lokale Web-UI. Ganz ohne Installation geht es [direkt im Browser](https://cfdrop.synapair.com/de/).

[![npm](https://img.shields.io/npm/v/cfdrop-cli?color=f47d20&label=npm)](https://www.npmjs.com/package/cfdrop-cli)
[![CI](https://github.com/synapair/cfdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/synapair/cfdrop/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/synapair/cfdrop?color=f47d20)](https://github.com/synapair/cfdrop/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](https://nodejs.org/)

[English](../../README.md) · **Deutsch** · [Español](./README.es.md) · [Français](./README.fr.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [简体中文](./README.zh.md)

</div>

> Dies ist eine Übersetzung. Maßgeblich ist die [englische README](../../README.md).

---

## Funktionen

Ihre Dateien landen in einem Worker, einem R2-Bucket und einem KV-Namespace, die CF Drop in Ihrem eigenen Cloudflare-Konto einrichtet (standardmäßig alle `cfdrop`). Uploads gehen direkt von Ihrem Rechner an die Cloudflare-API, niemand sonst bekommt Ihre Dateien oder Tokens in die Hand.

- **Noch kein R2? Kein Problem.** Ohne R2 (z. B. bei einem kostenlosen Konto ohne Zahlungsmethode) werden Dateien bis 25 MB in Workers KV gespeichert. Sobald Sie R2 aktivieren, nutzen neue Uploads automatisch R2.
- **Links nach Ihren Regeln.** Legen Sie eine Ablaufzeit fest (`1h`, `24h`, `7d` oder ein ISO-8601-Datum), setzen Sie ein Passwort oder zählen Sie Aufrufe und Herkunftsländer.

Außerdem:

- Anmeldung per Cloudflare-OAuth im Browser (PKCE) oder mit einem eingefügten Code in SSH-Sitzungen, VMs und Containern. Für CI funktioniert ein API-Token mit eingeschränkten Rechten.
- CLI, interaktive TUI, Desktop-App (macOS, Windows, Linux) und lokale Web-UI mit gemeinsamer Konfiguration und gemeinsamem Upload-Verlauf.
- Englisch, Deutsch, Spanisch, Französisch, Japanisch, Koreanisch und vereinfachtes Chinesisch, auch auf den Seiten, die Empfänger Ihrer Links sehen.
- Technische Details: gesalzenes PBKDF2-SHA256 mit signierten `HttpOnly`-Cookies, `Cache-Control`-Voreinstellungen, `ETag` / `304`, `?dl=1` für erzwungene Downloads und Tracking nach der Antwort (`ctx.waitUntil`).

## Installation

| Methode | Befehl |
| :--- | :--- |
| npm (Node.js 22.18 oder neuer) | `npm install -g cfdrop-cli` |
| Einmalig ohne Installation | `npx cfdrop-cli` |
| Homebrew CLI (macOS, Linux) | `brew install synapair/tap/cfdrop` |
| Homebrew Desktop-App (macOS) | `brew install --cask synapair/tap/cfdrop` |
| Desktop-App (Linux: Ubuntu, Debian, Fedora, openSUSE) | `curl -fsSL https://cfdrop.synapair.com/install.sh \| sh` |
| Scoop (Windows) | `scoop bucket add synapair https://github.com/synapair/scoop-bucket`<br />`scoop install synapair/cfdrop` |
| Nix | `nix run github:synapair/cfdrop` |

Das npm-Paket heißt `cfdrop-cli` und installiert den Befehl `cfdrop`.

Vorgefertigte Binaries für macOS, Linux und Windows, die Desktop-App sowie Linux-Pakete (`.deb` / `.rpm` / `.apk`) liegen jedem [GitHub-Release](https://github.com/synapair/cfdrop/releases) zusammen mit `SHA256SUMS.txt` bei.

## Schnellstart

```bash
cfdrop login              # im Browser bei Cloudflare anmelden
cfdrop ./report.pdf       # Datei hochladen; die öffentliche URL wird ausgegeben und kopiert
```

Beim ersten Upload werden Worker, KV-Namespace und (falls R2 aktiviert ist) der R2-Bucket automatisch angelegt.

`cfdrop` ohne Argumente öffnet das interaktive Dashboard. Dort können Sie sich anmelden, Einstellungen und Sprache ändern, Dateien hochladen, gehostete Dateien durchsuchen und Zugriffsstatistiken ansehen.

## Authentifizierung

### Cloudflare-OAuth (empfohlen)

```bash
cfdrop login              # Anmeldung im Browser (PKCE, Callback auf http://127.0.0.1:8976)
cfdrop login --remote     # auf beliebigem Gerät bestätigen und Code einfügen, für SSH-Sitzungen, VMs und Container
cfdrop whoami             # aktuelle Sitzung anzeigen
cfdrop logout             # Tokens widerrufen und abmelden
```

CF Drop verwendet einen öffentlichen OAuth-Client mit diesen Berechtigungen: `workers-scripts.edit`, `workers-scripts.admin`, `workers-kv-storage.write`, `workers-r2-bucket-item.write`, `workers-r2.write`, `account-settings.read`, `user-details.read` und `offline_access`.

Tokens werden ausschließlich in `~/.config/cfdrop/oauth-tokens.json` (Modus `0600`) gespeichert, nie in Projektdateien. Für einen eigenen OAuth-Client übergeben Sie `--client-id <id>` oder setzen `CF_OAUTH_CLIENT_ID`.

### API-Token (CI und Automatisierung)

Erstellen Sie unter **Cloudflare-Dashboard → My Profile → API Tokens** ein benutzerdefiniertes Token mit diesen Kontoberechtigungen:

| Berechtigung | Zugriff |
| :--- | :--- |
| Workers Scripts | Edit |
| Workers KV Storage | Edit |
| Workers R2 Storage | Edit |

Dann setzen Sie:

```bash
export CFDROP_ACCOUNT_ID="your-account-id"
export CFDROP_API_TOKEN="your-api-token"
```

## CLI-Verwendung

```bash
# Hochladen
cfdrop upload ./proposal.pdf \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# Gehostete Dateien verwalten
cfdrop list [--json]
cfdrop stats q4/proposal.pdf [--json]
cfdrop delete q4/proposal.pdf

# Worker
cfdrop deploy [--worker <name>] [--rotate-secret]
cfdrop deploy --emit-worker ./cfdrop-worker.js

# Einrichtung
cfdrop setup
cfdrop config [show | init --global]
```

`cfdrop --help` zeigt alle Befehle und Optionen.

## Desktop-App und Web-UI

Die Desktop-App ist auf jeder Plattform nativ (SwiftUI auf macOS, WPF auf Windows, GTK 4 auf Linux) und nutzt denselben TypeScript-Kern wie die CLI. Ein Upload funktioniert daher in beiden gleich.

| Plattform | Details |
| :--- | :--- |
| macOS (arm64, x64) | `CF Drop.app` (`.zip` oder `.dmg`). Finder-Schnellaktionen, Drag & Drop auf Fenster oder Dock sowie „Öffnen mit“. |
| Windows (x64, arm64) | Installer (`-setup.exe`). Einträge im Explorer-Kontextmenü. |
| Linux (x64, arm64) | `.deb`, `.rpm` oder `.tar.gz`; benötigt GTK 4.14 oder neuer (Ubuntu 24.04, Debian 13, Fedora 40). Menüeinträge für Nautilus (GNOME), Nemo (Cinnamon) und Dolphin (KDE). |

### Über das Kontextmenü teilen

Nach dem ersten Start fügt CF Drop dem Kontextmenü Ihres Dateimanagers zwei Einträge hinzu:

- **Mit CF Drop teilen** lädt die ausgewählten Dateien sofort mit Ihren Standardeinstellungen hoch, kopiert die Links in die Zwischenablage und zeigt eine Benachrichtigung. Ein kleines Fenster zeigt Fortschritt und Links.
- **In CF Drop öffnen** öffnet die Dateien in der App, damit Sie vorher Ablaufzeit, Passwort oder eine eigene URL festlegen können.

Zu finden unter: macOS – Finder > Rechtsklick > **Schnellaktionen**; Windows – Explorer > Rechtsklick (unter Windows 11 unter **Weitere Optionen anzeigen**); Linux – Nautilus > Rechtsklick > **Skripte** bzw. direkt im Menü von Nemo und Dolphin. Die Einträge folgen der Sprache der App (unter macOS der Systemsprache).

### Aus dem Quellcode starten

```bash
npm run native:mac -- --run   # Desktop-App bauen und starten (macOS)
npm run web                   # lokale Web-UI auf http://127.0.0.1:4173 starten
```

## Konfiguration

Einstellungen werden in dieser Reihenfolge ausgewertet (höchste Priorität zuerst):

1. CLI-Flags wie `--worker`, `--storage`, `--lang` und `--client-id`
2. Umgebungsvariablen wie `CFDROP_ACCOUNT_ID`, `CFDROP_API_TOKEN`, `CFDROP_WORKER_NAME`, `CFDROP_R2_BUCKET`, `CFDROP_CUSTOM_DOMAIN` und `CFDROP_LANG`
3. Projektkonfiguration: `.cfdroprc.json` oder `cfdrop.config.json` (siehe [`examples/cfdrop.config.json`](../../examples/cfdrop.config.json))
4. Globale Konfiguration: `~/.config/cfdrop/config.json`
5. Standardwerte: Worker, R2-Bucket und KV-Namespace heißen `cfdrop`, Seitentitel `CF Drop`

## Programmatisches SDK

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

Ein vollständiges Beispiel finden Sie in [`examples/sdk-usage.ts`](../../examples/sdk-usage.ts).

## Sprachen

Standard ist Englisch. Unterstützte Locales: `en`, `de`, `es`, `fr`, `ja`, `ko`, `zh` (vereinfachtes Chinesisch).

- Die Sprache lässt sich im Dashboard, in der Desktop-App und in der Web-UI ohne Neustart wechseln.
- Für einen einzelnen Befehl: `--lang <code>` oder `CFDROP_LANG=<code>`.
- Seiten für Besucher (Passwort, abgelaufen, nicht gefunden) folgen der Browsersprache (`Accept-Language`).

Wie Sie eine Sprache hinzufügen, steht in [`CONTRIBUTING.md`](../../CONTRIBUTING.md#adding-a-new-language-i18n).

## Entwicklung

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install

npm start             # CLI aus dem Quellcode starten
npm run dev:web       # Web-UI mit Live-Reload
npm run check         # Repository-Prüfung, Typprüfung und Tests
npm run build:all     # Worker-Bundle, CLI/SDK, Web-UI und Desktop-App bauen
```

Projektstruktur, Speicherschema und Sicherheitsmodell: [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md). Release-Pakete: [`docs/PACKAGING.md`](../PACKAGING.md).

## Mitwirken

Fehlerberichte, Ideen und Pull Requests sind willkommen. Bitte lesen Sie vorher [`CONTRIBUTING.md`](../../CONTRIBUTING.md).

## Sicherheit

Bitte melden Sie Sicherheitslücken nicht in öffentlichen Issues. Wie Sie sie vertraulich melden, steht in [`SECURITY.md`](../../SECURITY.md).

## Autor

CF Drop wird von [Synapair](https://synapair.com) entwickelt.

## Lizenz

[MIT](../../LICENSE)

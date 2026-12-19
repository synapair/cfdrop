<div align="center">

# CF Drop

**Hébergement et partage de fichiers statiques BYOA (Bring Your Own Account) sur Cloudflare Workers + R2 + Workers KV**

Aucun serveur externe · Zéro dépendance d'exécution · TUI interactive & CLI · App native légère & Web UI

[English](../../README.md) | [日本語](./README.ja.md) | [简体中文](./README.zh.md) | [한국어](./README.ko.md) | [Español](./README.es.md) | **Français** | [Deutsch](./README.de.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](../../LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## Pourquoi CF Drop ?

**CF Drop** (commande et paquet : `cfdrop`) vous permet de téléverser des fichiers statiques locaux directement dans **votre propre compte Cloudflare** et de les partager instantanément via une URL publique, sans confier vos fichiers, jetons API ou sessions OAuth à un service tiers.

- **100 % BYOA & stockage sans friction** : Provisionne automatiquement Workers KV (`cfdrop`), R2 (`cfdrop`) et déploie le Worker (`cfdrop`) via l'API REST Cloudflare. **Même si R2 n'est pas encore activé**, `cfdrop` bascule automatiquement sur **Workers KV** (jusqu'à 25 Mo) et passe à R2 dès son activation.
- **OAuth 2.0 Cloudflare intégré** : Connectez-vous via `cfdrop login` (navigateur + PKCE) ou `cfdrop login --device` (SSH / VM / conteneurs) avec renouvellement silencieux des jetons, ou utilisez un API Token statique pour le CI/CD.
- **TUI interactive + CLI rapide** : Lancez `cfdrop` sans argument pour ouvrir le tableau de bord interactif, téléverser via l'assistant, parcourir les fichiers, consulter les statistiques par pays et gérer votre Worker.
- **Application native légère & Web UI** : Applications natives (~7–8 Mo, Go + WebView système) pour macOS (`CF Drop.app`), Linux et Windows, plus une Web UI locale (`npm run web`).
- **Fonctionnalités Edge** : Expiration (`1h`, `24h`, `7d`, ISO-8601), protection par mot de passe (**PBKDF2-SHA256** côté client + cookies `HttpOnly` signés HMAC-SHA256 `cfdrop_auth`), `If-None-Match` (`304 Not Modified`), téléchargement `?dl=1`, contrôle du cache et suivi d'accès non bloquant (`ctx.waitUntil`).
- **Multilingue (7 langues)** : Anglais par défaut (`en`), plus **japonais (`ja`), chinois simplifié (`zh`), coréen (`ko`), espagnol (`es`), français (`fr`) et allemand (`de`)**.

---

## Démarrage rapide

### Gestionnaires de paquets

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

### Binaires précompilés et code source

Téléchargez les binaires sur [**GitHub Releases**](https://github.com/synapair/cfdrop/releases) ou exécutez depuis les sources :

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install
npm start
```

---

## Authentification & Référence CLI

```bash
cfdrop login [--device]                 # Connexion OAuth 2.0
cfdrop logout / cfdrop whoami           # Déconnexion / Session actuelle
cfdrop upload ./report.pdf              # Téléverser un fichier
cfdrop upload ./proposal.pdf --slug q4/proposal.pdf --cache 7d --expires 24h --password "secret" --track
cfdrop list [--json]                    # Lister les fichiers
cfdrop stats <slug> [--json]            # Statistiques d'accès
cfdrop delete <slug>                    # Supprimer un fichier
cfdrop deploy [--rotate-secret]         # Déployer le Worker
```

Variables d'environnement : `CFDROP_ACCOUNT_ID` (ou `CF_ACCOUNT_ID`), `CFDROP_API_TOKEN` (ou `CF_API_TOKEN`), `CFDROP_LANG`. Ordre de priorité : options CLI > variables d'environnement > `.cfdroprc.json` / `cfdrop.config.json` > `~/.config/cfdrop/config.json` > valeurs par défaut (`cfdrop`).

---

## Développement & Compilation

```bash
npm run check          # Vérification du dépôt + TypeScript + tests Node et Go
npm run build:all      # Compiler Worker, CLI, Web et App native
npm run build:bin      # Compiler les binaires CLI autonomes -> dist/bin/
```

Consultez [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) et [`docs/PACKAGING.md`](../PACKAGING.md) pour plus d'informations.

## Licence

[MIT](../../LICENSE)

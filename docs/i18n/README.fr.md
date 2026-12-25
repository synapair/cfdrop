<div align="center">

<img src="../../src/app/packaging/app-icon.svg" width="84" height="84" alt="Logo CF Drop" />

# CF Drop

**Partagez des fichiers depuis votre propre compte Cloudflare en quelques secondes.**

CF Drop envoie des fichiers vers Cloudflare Workers, R2 et Workers KV sur **votre** compte et vous donne un lien public.<br />
Vos fichiers restent dans votre compte, et vous vous connectez avec le compte Cloudflare que vous avez déjà. Disponible en CLI, en TUI interactive, en application de bureau et en interface web locale. Vous pouvez aussi [l'utiliser dans le navigateur](https://cfdrop.synapair.com/fr/), sans rien installer.

[![npm](https://img.shields.io/npm/v/cfdrop-cli?color=f47d20&label=npm)](https://www.npmjs.com/package/cfdrop-cli)
[![CI](https://github.com/synapair/cfdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/synapair/cfdrop/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/synapair/cfdrop?color=f47d20)](https://github.com/synapair/cfdrop/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](https://nodejs.org/)

[English](../../README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · **Français** · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [简体中文](./README.zh.md)

</div>

> Ceci est une traduction. La version de référence est le [README en anglais](../../README.md).

---

## Fonctionnalités

Vos fichiers sont stockés dans un Worker, un bucket R2 et un namespace KV que CF Drop crée dans votre propre compte Cloudflare (tous nommés `cfdrop` par défaut). Les envois partent directement de votre machine vers l'API Cloudflare : personne d'autre ne détient vos fichiers ni vos jetons.

- **Pas encore de R2 ? Aucun souci.** Sans R2 (par exemple sur un compte gratuit sans moyen de paiement), les fichiers jusqu'à 25 Mo sont stockés dans Workers KV. Dès que vous activez R2, les nouveaux envois l'utilisent automatiquement.
- **Vos liens, vos règles.** Fixez une expiration (`1h`, `24h`, `7d` ou une date ISO 8601), ajoutez un mot de passe ou comptez les consultations et les pays d'origine.

Et aussi :

- Connexion via Cloudflare OAuth dans le navigateur (PKCE) ou en collant un code dans les sessions SSH, les VM et les conteneurs. Pour la CI, un jeton d'API aux droits limités fonctionne aussi.
- Une CLI, une TUI interactive, une application de bureau (macOS, Windows, Linux) et une interface web locale, avec la même configuration et le même historique d'envois.
- Anglais, allemand, espagnol, français, japonais, coréen et chinois simplifié, y compris sur les pages que voient les personnes qui ouvrent vos liens.
- Côté technique : PBKDF2-SHA256 salé avec cookies `HttpOnly` signés, préréglages `Cache-Control`, `ETag` / `304`, `?dl=1` pour forcer le téléchargement et suivi exécuté après la réponse (`ctx.waitUntil`).

## Installation

| Méthode | Commande |
| :--- | :--- |
| npm (Node.js 22.18 ou plus récent) | `npm install -g cfdrop-cli` |
| Lancer sans installer | `npx cfdrop-cli` |
| CLI via Homebrew (macOS, Linux) | `brew install synapair/tap/cfdrop` |
| Application de bureau via Homebrew (macOS) | `brew install --cask synapair/tap/cfdrop` |
| Application de bureau (Linux : Ubuntu, Debian, Fedora, openSUSE) | `curl -fsSL https://cfdrop.synapair.com/install.sh \| sh` |
| Scoop (Windows) | `scoop bucket add synapair https://github.com/synapair/scoop-bucket`<br />`scoop install synapair/cfdrop` |
| Nix | `nix run github:synapair/cfdrop` |

Le paquet npm s'appelle `cfdrop-cli` et installe la commande `cfdrop`.

Chaque [version GitHub](https://github.com/synapair/cfdrop/releases) contient des binaires pour macOS, Linux et Windows, l'application de bureau et des paquets Linux `.deb` / `.rpm` / `.apk`, avec `SHA256SUMS.txt`.

## Démarrage rapide

```bash
cfdrop login              # se connecter à Cloudflare dans le navigateur
cfdrop ./report.pdf       # envoyer un fichier ; l'URL publique est affichée et copiée
```

Le premier envoi crée automatiquement le Worker, le namespace KV et le bucket R2 (si R2 est activé).

Lancez `cfdrop` sans argument pour ouvrir le tableau de bord interactif. Vous pouvez vous y connecter, modifier les réglages et la langue, envoyer des fichiers, parcourir les fichiers hébergés et consulter les statistiques d'accès.

## Authentification

### OAuth Cloudflare (recommandé)

```bash
cfdrop login              # connexion dans le navigateur (PKCE, callback sur http://127.0.0.1:8976)
cfdrop login --remote     # autoriser sur n'importe quel appareil et coller un code, pour SSH, VM et conteneurs
cfdrop whoami             # afficher la session en cours
cfdrop logout             # révoquer les jetons et se déconnecter
```

CF Drop utilise un client OAuth public avec ces autorisations : `workers-scripts.edit`, `workers-scripts.admin`, `workers-kv-storage.write`, `workers-r2-bucket-item.write`, `workers-r2.write`, `account-settings.read`, `user-details.read` et `offline_access`.

Les jetons sont stockés uniquement dans `~/.config/cfdrop/oauth-tokens.json` (mode `0600`), jamais dans les fichiers du projet. Pour utiliser votre propre client OAuth, passez `--client-id <id>` ou définissez `CF_OAUTH_CLIENT_ID`.

### Jeton d'API (CI et automatisation)

Créez un jeton personnalisé dans **tableau de bord Cloudflare → My Profile → API Tokens** avec ces autorisations de compte :

| Autorisation | Accès |
| :--- | :--- |
| Workers Scripts | Edit |
| Workers KV Storage | Edit |
| Workers R2 Storage | Edit |

Puis définissez :

```bash
export CFDROP_ACCOUNT_ID="your-account-id"
export CFDROP_API_TOKEN="your-api-token"
```

## Utilisation de la CLI

```bash
# Envoyer
cfdrop upload ./proposal.pdf \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# Gérer les fichiers hébergés
cfdrop list [--json]
cfdrop stats q4/proposal.pdf [--json]
cfdrop delete q4/proposal.pdf

# Worker
cfdrop deploy [--worker <name>] [--rotate-secret]
cfdrop deploy --emit-worker ./cfdrop-worker.js

# Configuration
cfdrop setup
cfdrop config [show | init --global]
```

Lancez `cfdrop --help` pour voir toutes les commandes et options.

## Application de bureau et interface web

L'application de bureau est native sur chaque plateforme (SwiftUI sur macOS, WPF sur Windows, GTK 4 sur Linux) et utilise le même cœur TypeScript que la CLI : un envoi fonctionne donc de la même façon depuis l'une ou l'autre.

| Plateforme | Détails |
| :--- | :--- |
| macOS (arm64, x64) | `CF Drop.app` (`.zip` ou `.dmg`). Actions rapides du Finder, glisser-déposer sur la fenêtre ou le Dock, et « Ouvrir avec ». |
| Windows (x64, arm64) | Installeur (`-setup.exe`). Entrées dans le menu contextuel de l'Explorateur. |
| Linux (x64, arm64) | `.deb`, `.rpm` ou `.tar.gz` ; nécessite GTK 4.14 ou plus récent (Ubuntu 24.04, Debian 13, Fedora 40). Entrées de menu pour Nautilus (GNOME), Nemo (Cinnamon) et Dolphin (KDE). |

### Partager depuis le clic droit

Après le premier lancement, CF Drop ajoute deux entrées au menu contextuel de votre gestionnaire de fichiers :

- **Partager avec CF Drop** envoie aussitôt les fichiers sélectionnés avec vos réglages par défaut, copie les liens dans le presse-papiers et affiche une notification. Une petite fenêtre affiche la progression et les liens.
- **Ouvrir dans CF Drop** ouvre les fichiers dans l'application pour définir d'abord une expiration, un mot de passe ou une URL personnalisée.

Où les trouver : sur macOS, Finder > clic droit > **Actions rapides** ; sur Windows, Explorateur > clic droit (sous Windows 11, dans **Afficher plus d'options**) ; sous Linux, Nautilus > clic droit > **Scripts**, ou directement dans les menus de Nemo et Dolphin. Les entrées suivent la langue de l'application (sur macOS, celle du système).

### Lancer depuis le code source

```bash
npm run native:mac -- --run   # compiler et lancer l'application de bureau (macOS)
npm run web                   # lancer l'interface web locale sur http://127.0.0.1:4173
```

## Configuration

Les réglages sont lus dans cet ordre (priorité la plus haute d'abord) :

1. Options de la CLI comme `--worker`, `--storage`, `--lang` et `--client-id`
2. Variables d'environnement comme `CFDROP_ACCOUNT_ID`, `CFDROP_API_TOKEN`, `CFDROP_WORKER_NAME`, `CFDROP_R2_BUCKET`, `CFDROP_CUSTOM_DOMAIN` et `CFDROP_LANG`
3. Configuration du projet : `.cfdroprc.json` ou `cfdrop.config.json` (voir [`examples/cfdrop.config.json`](../../examples/cfdrop.config.json))
4. Configuration globale : `~/.config/cfdrop/config.json`
5. Valeurs par défaut : Worker, bucket R2 et namespace KV nommés `cfdrop` ; titre du site `CF Drop`

## SDK programmatique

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

Un exemple complet se trouve dans [`examples/sdk-usage.ts`](../../examples/sdk-usage.ts).

## Langues

L'anglais est la langue par défaut. Locales prises en charge : `en`, `de`, `es`, `fr`, `ja`, `ko`, `zh` (chinois simplifié).

- Changez de langue dans le tableau de bord, l'application de bureau ou l'interface web sans redémarrer.
- Pour une seule commande : `--lang <code>` ou `CFDROP_LANG=<code>`.
- Les pages vues par les visiteurs (mot de passe, lien expiré, introuvable) suivent la langue du navigateur (`Accept-Language`).

Pour ajouter une langue, voir [`CONTRIBUTING.md`](../../CONTRIBUTING.md#adding-a-new-language-i18n).

## Développement

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install

npm start             # lancer la CLI depuis le code source
npm run dev:web       # interface web avec rechargement à chaud
npm run check         # audit du dépôt, vérification des types et tests
npm run build:all     # bundle du Worker, CLI/SDK, interface web et application de bureau
```

La structure du projet, le schéma de stockage et le modèle de sécurité sont décrits dans [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md). Le packaging des versions est décrit dans [`docs/PACKAGING.md`](../PACKAGING.md).

## Contribuer

Les rapports de bugs, les idées et les pull requests sont les bienvenus. Merci de lire [`CONTRIBUTING.md`](../../CONTRIBUTING.md) avant d'ouvrir une pull request.

## Sécurité

Ne signalez pas les vulnérabilités dans des issues publiques. Consultez [`SECURITY.md`](../../SECURITY.md) pour les signaler en privé.

## Auteur

CF Drop est créé par [Synapair](https://synapair.com).

## Licence

[MIT](../../LICENSE)

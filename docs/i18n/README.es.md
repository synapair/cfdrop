<div align="center">

# CF Drop

**Alojamiento y compartición de archivos estáticos BYOA (Bring Your Own Account) con Cloudflare Workers + R2 + Workers KV**

Sin servidores externos · Sin dependencias en tiempo de ejecución · TUI interactiva & CLI · App nativa ligera & Web UI

[English](../../README.md) | [日本語](./README.ja.md) | [简体中文](./README.zh.md) | [한국어](./README.ko.md) | **Español** | [Français](./README.fr.md) | [Deutsch](./README.de.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](../../LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## ¿Por qué CF Drop?

**CF Drop** (comando y paquete: `cfdrop`) te permite subir archivos estáticos locales directamente a **tu propia cuenta de Cloudflare** y compartirlos al instante mediante una URL pública, sin confiar tus archivos, tokens de API ni sesiones OAuth a servicios de terceros.

- **100% BYOA y almacenamiento sin fricción**: Aprovisiona automáticamente Workers KV (`cfdrop`), R2 (`cfdrop`) y despliega el Worker (`cfdrop`) vía la API REST de Cloudflare. **Incluso si R2 aún no está habilitado**, `cfdrop` utiliza automáticamente **Workers KV** (hasta 25 MB) y cambia a R2 en cuanto se habilita.
- **OAuth 2.0 integrado**: Inicia sesión con `cfdrop login` (navegador + PKCE) o `cfdrop login --device` (para SSH / VMs / contenedores) con renovación automática de tokens y detección de Account ID, o usa un API Token estático para CI/CD.
- **TUI interactiva + CLI rápida**: Ejecuta `cfdrop` sin argumentos para abrir el panel interactivo, subir archivos con asistente, listar archivos, ver estadísticas por país y gestionar tu Worker.
- **App nativa ligera y Web UI**: Aplicaciones nativas (~7–8 MB, Go + WebView del sistema) para macOS (`CF Drop.app`), Linux y Windows, además de una Web UI local (`npm run web`).
- **Funciones Edge**: Expiración (`1h`, `24h`, `7d`, ISO-8601), protección por contraseña con **PBKDF2-SHA256** + cookies `HttpOnly` firmadas con HMAC-SHA256 (`cfdrop_auth`), `If-None-Match` (`304 Not Modified`), descarga con `?dl=1`, control de caché y registro de accesos no bloqueante (`ctx.waitUntil`).
- **Soporte en 7 idiomas (i18n)**: Inglés por defecto (`en`), más **japonés (`ja`), chino simplificado (`zh`), coreano (`ko`), español (`es`), francés (`fr`) y alemán (`de`)**.

---

## Inicio rápido

### Gestores de paquetes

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

### Binarios precompilados y código fuente

Descarga los binarios CLI y de escritorio desde [**GitHub Releases**](https://github.com/synapair/cfdrop/releases) o ejecuta desde el código fuente:

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install
npm start
```

---

## Autenticación y referencia CLI

```bash
cfdrop login [--device]                 # Iniciar sesión con OAuth 2.0
cfdrop logout / cfdrop whoami           # Cerrar sesión / Ver sesión actual
cfdrop upload ./report.pdf              # Subir archivo
cfdrop upload ./proposal.pdf --slug q4/proposal.pdf --cache 7d --expires 24h --password "secret" --track
cfdrop list [--json]                    # Listar archivos alojados
cfdrop stats <slug> [--json]            # Estadísticas de acceso
cfdrop delete <slug>                    # Eliminar archivo
cfdrop deploy [--rotate-secret]         # Desplegar Worker
```

Variables de entorno: `CFDROP_ACCOUNT_ID` (o `CF_ACCOUNT_ID`), `CFDROP_API_TOKEN` (o `CF_API_TOKEN`), `CFDROP_LANG`. Precedencia: flags CLI > variables de entorno > `.cfdroprc.json` / `cfdrop.config.json` > `~/.config/cfdrop/config.json` > valores por defecto (`cfdrop`).

---

## Desarrollo y compilación

```bash
npm run check          # Verificación del repositorio + TypeScript + pruebas Node y Go
npm run build:all      # Compilar Worker, CLI, Web y App nativa
npm run build:bin      # Compilar binarios CLI independientes -> dist/bin/
```

Consulta [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) y [`docs/PACKAGING.md`](../PACKAGING.md) para más detalles.

## Licencia

[MIT](../../LICENSE)

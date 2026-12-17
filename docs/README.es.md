<div align="center">

# cfdrop

**Alojamiento y compartición de archivos estáticos BYOA (Bring Your Own Account) con Cloudflare Workers + R2 + Workers KV**

Sin servidores externos · Sin dependencias en tiempo de ejecución · TUI interactiva & CLI · App nativa ligera & Web UI

[English](../README.md) | [日本語](./README.ja.md) | [简体中文](./README.zh.md) | [한국어](./README.ko.md) | **Español** | [Français](./README.fr.md) | [Deutsch](./README.de.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](../LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## ¿Por qué cfdrop?

`cfdrop` te permite subir archivos estáticos locales directamente a **tu propia cuenta de Cloudflare** y compartirlos al instante mediante una URL pública, sin confiar tus archivos, tokens de API ni sesiones OAuth a servicios de terceros.

- **100% BYOA y almacenamiento sin fricción**: Aprovisiona automáticamente Workers KV, R2 y despliega el Gateway Worker vía la API REST de Cloudflare. **Incluso si R2 aún no está habilitado**, `cfdrop` utiliza automáticamente **Workers KV** (hasta 25 MB) y cambia a R2 en cuanto se habilita.
- **OAuth 2.0 integrado**: Inicia sesión con `cfdrop login` (navegador + PKCE) o `cfdrop login --device` (para SSH / VMs / contenedores) con renovación automática de tokens y detección de Account ID, o usa un API Token estático para CI/CD.
- **TUI interactiva + CLI rápida**: Ejecuta `cfdrop` sin argumentos para abrir el panel interactivo, subir archivos con asistente, listar archivos, ver estadísticas por país y gestionar tu Worker.
- **App nativa ligera y Web UI**: Ejecutables nativos (~7–8 MB, Go + WebView del sistema) listos para usar en macOS, Linux y Windows en la raíz del repositorio, además de una Web GUI local (`npm run web`).
- **Funciones Edge**: Expiración (`1h`, `24h`, `7d`, ISO-8601), protección por contraseña con **PBKDF2-SHA256** + cookies `HttpOnly` firmadas con HMAC-SHA256, control de caché y registro de accesos no bloqueante (`ctx.waitUntil`).
- **Soporte en 7 idiomas (i18n)**: Inglés por defecto (`en`), más **japonés (`ja`), chino simplificado (`zh`), coreano (`ko`), español (`es`), francés (`fr`) y alemán (`de`)**.

---

## Inicio rápido

### Opción A: Binarios nativos precompilados (en la raíz del repositorio)

- **macOS (Apple Silicon)**: [`darwin-arm64/cfdrop`](../darwin-arm64/) (`cfdrop` y `cfdrop.app`)
- **macOS (Intel)**: [`darwin-x64/cfdrop`](../darwin-x64/)
- **Linux (x86_64)**: [`linux-amd64/cfdrop`](../linux-amd64/)
- **Linux (ARM64)**: [`linux-arm64/cfdrop`](../linux-arm64/)
- **Windows (x64)**: [`windows-amd64/cfdrop.exe`](../windows-amd64/)
- **Windows (ARM64)**: [`windows-arm64/cfdrop.exe`](../windows-arm64/)

```bash
# Ejemplo en macOS (Apple Silicon)
open ./darwin-arm64/cfdrop.app
# o desde la terminal
./darwin-arm64/cfdrop
```

> Los binarios CLI independientes están disponibles en **GitHub Releases** o mediante `npm run build:bin` (`dist/bin/`).

### Opción B: Ejecutar desde el código fuente (Node.js >= 22.18)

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
cfdrop deploy [--rotate-secret]         # Desplegar Gateway Worker
```

Variables de entorno: `CF_ACCOUNT_ID`, `CF_API_TOKEN`. Precedencia: flags CLI > variables de entorno > `.cfdroprc.json` / `cfdrop.config.json` > `~/.config/cfdrop/config.json` > valores por defecto.

---

## Estructura del proyecto

```text
cfdrop/
├── .github/workflows/          # CI (Node 22/24) y publicación de binarios
├── darwin-arm64/               # Binario nativo macOS Apple Silicon & cfdrop.app
├── darwin-x64/                 # Binario nativo macOS Intel
├── linux-amd64/                # Binario nativo Linux x86_64
├── linux-arm64/                # Binario nativo Linux ARM64
├── windows-amd64/              # Ejecutable nativo Windows x64
├── windows-arm64/              # Ejecutable nativo Windows ARM64
├── docs/                       # Arquitectura y README en 7 idiomas
├── examples/                   # Configuración de ejemplo y uso del Core SDK
├── scripts/                    # Compilador de binarios CLI multi-OS (Bun)
├── src/
│   ├── cli/                    # TUI interactiva, CLI y catálogos en 7 idiomas
│   ├── app/                    # App de escritorio nativa ligera (Go + WebView)
│   ├── web/                    # Web GUI local y servidor API en Node
│   ├── ui/                     # UI compartida en React y tokens de tema
│   ├── core/                   # Cliente Cloudflare API, OAuth, deploy, uploader
│   ├── shared/                 # Tipos, criptografía, MIME, parsers, i18n
│   └── worker/                 # Cloudflare Gateway Worker
└── tests/                      # Pruebas unitarias y end-to-end
```

## Desarrollo y compilación

```bash
npm run typecheck:all  # Verificación estricta de TypeScript
npm test               # Pruebas unitarias y de integración en Node.js
npm run test:app       # Pruebas del backend nativo en Go
npm run build:all      # Compilar CLI, Web y App nativa
npm run build:bin      # Compilar binarios CLI independientes -> dist/bin/
```

## Licencia

[MIT](../LICENSE)

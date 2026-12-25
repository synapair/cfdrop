<div align="center">

<img src="../../src/app/packaging/app-icon.svg" width="84" height="84" alt="Logotipo de CF Drop" />

# CF Drop

**Comparte archivos desde tu propia cuenta de Cloudflare en segundos.**

CF Drop sube archivos a Cloudflare Workers, R2 y Workers KV en **tu** cuenta y te da un enlace público.<br />
Tus archivos se quedan en tu cuenta y entras con la cuenta de Cloudflare que ya tienes. Disponible como CLI, TUI interactiva, aplicación de escritorio e interfaz web local. También puedes [usarlo en el navegador](https://cfdrop.synapair.com/es/) sin instalar nada.

[![npm](https://img.shields.io/npm/v/cfdrop-cli?color=f47d20&label=npm)](https://www.npmjs.com/package/cfdrop-cli)
[![CI](https://github.com/synapair/cfdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/synapair/cfdrop/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/synapair/cfdrop?color=f47d20)](https://github.com/synapair/cfdrop/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](https://nodejs.org/)

[English](../../README.md) · [Deutsch](./README.de.md) · **Español** · [Français](./README.fr.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [简体中文](./README.zh.md)

</div>

> Esta es una traducción. La versión de referencia es el [README en inglés](../../README.md).

---

## Características

Tus archivos se guardan en un Worker, un bucket de R2 y un namespace de KV que CF Drop crea en tu propia cuenta de Cloudflare (todos se llaman `cfdrop` por defecto). Las subidas van directamente de tu equipo a la API de Cloudflare, así que nadie más guarda tus archivos ni tus tokens.

- **¿Todavía sin R2? No pasa nada.** Sin R2 (por ejemplo, en una cuenta gratuita sin método de pago), los archivos de hasta 25 MB se guardan en Workers KV. Cuando actives R2, las nuevas subidas lo usarán automáticamente.
- **Tú decides cómo son tus enlaces.** Pon una caducidad (`1h`, `24h`, `7d` o una fecha ISO 8601), añade una contraseña o cuenta las visitas y los países de origen.

Además:

- Inicio de sesión con Cloudflare OAuth en el navegador (PKCE) o pegando un código en sesiones SSH, máquinas virtuales y contenedores. Para CI sirve un token de API con permisos limitados.
- CLI, TUI interactiva, aplicación de escritorio (macOS, Windows, Linux) e interfaz web local, con la misma configuración e historial de subidas.
- Inglés, alemán, español, francés, japonés, coreano y chino simplificado, también en las páginas que ve quien abre tus enlaces.
- Detalles técnicos: PBKDF2-SHA256 con sal y cookies `HttpOnly` firmadas, ajustes predefinidos de `Cache-Control`, `ETag` / `304`, `?dl=1` para forzar la descarga y registro de visitas después de la respuesta (`ctx.waitUntil`).

## Instalación

| Método | Comando |
| :--- | :--- |
| npm (Node.js 22.18 o posterior) | `npm install -g cfdrop-cli` |
| Ejecutar sin instalar | `npx cfdrop-cli` |
| CLI con Homebrew (macOS, Linux) | `brew install synapair/tap/cfdrop` |
| App de escritorio con Homebrew (macOS) | `brew install --cask synapair/tap/cfdrop` |
| Aplicación de escritorio (Linux: Ubuntu, Debian, Fedora, openSUSE) | `curl -fsSL https://cfdrop.synapair.com/install.sh \| sh` |
| Scoop (Windows) | `scoop bucket add synapair https://github.com/synapair/scoop-bucket`<br />`scoop install synapair/cfdrop` |
| Nix | `nix run github:synapair/cfdrop` |

El paquete de npm se llama `cfdrop-cli` e instala el comando `cfdrop`.

Cada [versión en GitHub](https://github.com/synapair/cfdrop/releases) incluye binarios para macOS, Linux y Windows, la app de escritorio y paquetes Linux `.deb` / `.rpm` / `.apk`, junto con `SHA256SUMS.txt`.

## Inicio rápido

```bash
cfdrop login              # inicia sesión en Cloudflare desde el navegador
cfdrop ./report.pdf       # sube un archivo; la URL pública se muestra y se copia
```

La primera subida crea automáticamente el Worker, el namespace de KV y el bucket de R2 (si R2 está activado).

Ejecuta `cfdrop` sin argumentos para abrir el panel interactivo. Desde ahí puedes iniciar sesión, cambiar la configuración y el idioma, subir archivos, explorar los archivos alojados y ver estadísticas de acceso.

## Autenticación

### OAuth de Cloudflare (recomendado)

```bash
cfdrop login              # inicio de sesión en el navegador (PKCE, callback en http://127.0.0.1:8976)
cfdrop login --remote     # autoriza en cualquier dispositivo y pega un código, para SSH, máquinas virtuales y contenedores
cfdrop whoami             # muestra la sesión actual
cfdrop logout             # revoca los tokens y cierra la sesión
```

CF Drop usa un cliente OAuth público con estos permisos: `workers-scripts.edit`, `workers-scripts.admin`, `workers-kv-storage.write`, `workers-r2-bucket-item.write`, `workers-r2.write`, `account-settings.read`, `user-details.read` y `offline_access`.

Los tokens se guardan solo en `~/.config/cfdrop/oauth-tokens.json` (modo `0600`), nunca en archivos del proyecto. Para usar tu propio cliente OAuth, pasa `--client-id <id>` o define `CF_OAUTH_CLIENT_ID`.

### Token de API (CI y automatización)

Crea un token personalizado en **panel de Cloudflare → My Profile → API Tokens** con estos permisos de cuenta:

| Permiso | Acceso |
| :--- | :--- |
| Workers Scripts | Edit |
| Workers KV Storage | Edit |
| Workers R2 Storage | Edit |

Y después define:

```bash
export CFDROP_ACCOUNT_ID="your-account-id"
export CFDROP_API_TOKEN="your-api-token"
```

## Uso de la CLI

```bash
# Subir
cfdrop upload ./proposal.pdf \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# Gestionar archivos alojados
cfdrop list [--json]
cfdrop stats q4/proposal.pdf [--json]
cfdrop delete q4/proposal.pdf

# Worker
cfdrop deploy [--worker <name>] [--rotate-secret]
cfdrop deploy --emit-worker ./cfdrop-worker.js

# Configuración
cfdrop setup
cfdrop config [show | init --global]
```

Ejecuta `cfdrop --help` para ver todos los comandos y opciones.

## App de escritorio e interfaz web

La app de escritorio es nativa en cada plataforma (SwiftUI en macOS, WPF en Windows, GTK 4 en Linux) y usa el mismo núcleo en TypeScript que la CLI, así que una subida funciona igual desde cualquiera de las dos.

| Plataforma | Detalles |
| :--- | :--- |
| macOS (arm64, x64) | `CF Drop.app` (`.zip` o `.dmg`). Acciones rápidas de Finder, arrastrar y soltar en la ventana o el Dock, y "Abrir con". |
| Windows (x64, arm64) | Instalador (`-setup.exe`). Entradas en el menú contextual del Explorador. |
| Linux (x64, arm64) | `.deb`, `.rpm` o `.tar.gz`; requiere GTK 4.14 o posterior (Ubuntu 24.04, Debian 13, Fedora 40). Entradas de menú para Nautilus (GNOME), Nemo (Cinnamon) y Dolphin (KDE). |

### Compartir desde el menú contextual

Tras el primer inicio, CF Drop añade dos entradas al menú contextual de tu gestor de archivos:

- **Compartir con CF Drop** sube los archivos seleccionados al instante con tu configuración predeterminada, copia los enlaces al portapapeles y muestra una notificación. Una pequeña ventana muestra el progreso y los enlaces.
- **Abrir en CF Drop** abre los archivos en la app para que antes puedas fijar una caducidad, una contraseña o una URL personalizada.

Dónde encontrarlas: en macOS, Finder > clic derecho > **Acciones rápidas**; en Windows, Explorador > clic derecho (en Windows 11, en **Mostrar más opciones**); en Linux, Nautilus > clic derecho > **Scripts**, o directamente en los menús de Nemo y Dolphin. Las entradas siguen el idioma de la app (en macOS, el del sistema).

### Ejecutar desde el código fuente

```bash
npm run native:mac -- --run   # compila e inicia la app de escritorio (macOS)
npm run web                   # inicia la interfaz web local en http://127.0.0.1:4173
```

## Configuración

Los ajustes se resuelven en este orden (de mayor a menor prioridad):

1. Opciones de la CLI como `--worker`, `--storage`, `--lang` y `--client-id`
2. Variables de entorno como `CFDROP_ACCOUNT_ID`, `CFDROP_API_TOKEN`, `CFDROP_WORKER_NAME`, `CFDROP_R2_BUCKET`, `CFDROP_CUSTOM_DOMAIN` y `CFDROP_LANG`
3. Configuración del proyecto: `.cfdroprc.json` o `cfdrop.config.json` (consulta [`examples/cfdrop.config.json`](../../examples/cfdrop.config.json))
4. Configuración global: `~/.config/cfdrop/config.json`
5. Valores predeterminados: Worker, bucket de R2 y namespace de KV llamados `cfdrop`; título del sitio `CF Drop`

## SDK programático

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

Encontrarás un ejemplo completo en [`examples/sdk-usage.ts`](../../examples/sdk-usage.ts).

## Idiomas

El idioma predeterminado es el inglés. Locales admitidos: `en`, `de`, `es`, `fr`, `ja`, `ko`, `zh` (chino simplificado).

- Cambia el idioma en el panel, la app de escritorio o la interfaz web sin reiniciar.
- Para un solo comando: `--lang <código>` o `CFDROP_LANG=<código>`.
- Las páginas que ven los visitantes (contraseña, caducado, no encontrado) siguen el idioma del navegador (`Accept-Language`).

Para añadir un idioma, consulta [`CONTRIBUTING.md`](../../CONTRIBUTING.md#adding-a-new-language-i18n).

## Desarrollo

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install

npm start             # ejecuta la CLI desde el código fuente
npm run dev:web       # interfaz web con recarga en vivo
npm run check         # auditoría del repositorio, comprobación de tipos y pruebas
npm run build:all     # bundle del Worker, CLI/SDK, interfaz web y app de escritorio
```

La estructura del proyecto, el esquema de almacenamiento y el modelo de seguridad están en [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md). El empaquetado de versiones está en [`docs/PACKAGING.md`](../PACKAGING.md).

## Contribuir

Los informes de errores, las ideas y los pull requests son bienvenidos. Lee [`CONTRIBUTING.md`](../../CONTRIBUTING.md) antes de abrir un pull request.

## Seguridad

No informes de vulnerabilidades en issues públicos. Consulta [`SECURITY.md`](../../SECURITY.md) para saber cómo hacerlo de forma privada.

## Autor

CF Drop está creado por [Synapair](https://synapair.com).

## Licencia

[MIT](../../LICENSE)

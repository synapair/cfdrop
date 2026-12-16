# Changelog

All notable changes to this project will be documented in this file.

## [0.1.0] - 2026-12-16

### Added
- **BYOA Gateway Cloudflare Worker** (`src/worker/gateway.ts`):
  - Workers KV metadata lookup (`meta:<slug>`) and R2 static file delivery with MIME type, `Content-Disposition`, `ETag`, `HEAD` support, and configurable `Cache-Control`.
  - Expiration enforcement returning `404` (or configurable `410`) with a localized expired page.
  - Password protection using salted PBKDF2-SHA256 (100,000 iterations), constant-time verification, HMAC-SHA256 signed `HttpOnly; Secure; SameSite=Lax` cookies bound to slug & password fingerprint, and forced `Cache-Control: private, no-store`.
  - Asynchronous lightweight access tracker (`ctx.waitUntil`) recording timestamp, country/region, User-Agent, and Referer into KV.
  - Automatic multi-language HTML pages (`en`, `ja`, `zh`, `ko`, `es`, `fr`, `de`) via `Accept-Language`.
- **Modular Core SDK** (`src/core/`):
  - Zero-dependency Cloudflare REST API v4 client for Workers, KV, R2, and Account discovery.
  - Self-contained Worker ES module generator (`worker-generator.ts`) supporting dev (`src/`), compiled (`dist/`), and embedded standalone binaries.
  - Layered configuration loader (`CLI > Env > Project > Global > Defaults`).
  - Cloudflare OAuth 2.0 authentication (`oauth.ts`) supporting Browser PKCE (RFC 7636), Device Authorization Grant (RFC 8628), OIDC discovery, automatic silent refresh, token revocation, and Account ID auto-discovery.
- **Interactive & Direct CLI** (`src/cli/`):
  - Zero-dependency TUI dashboard launched with `cf-drop` (post-launch guided setup, settings editor, drag-and-drop upload wizard, file manager with country bar charts, Gateway deploy/health check, live language switching).
  - Full direct CLI subcommands: `login`, `logout`, `whoami`, `setup`, `upload`, `deploy`, `list`, `stats`, `delete`, `config` with `--json` support and cross-platform clipboard copy.
  - Multi-language UI (English default + Japanese, Simplified Chinese, Korean, Spanish, French, German).
- **Cross-OS Standalone Binaries** (`scripts/build-binaries.mjs`):
  - Single-file native executables for macOS (arm64, x64), Linux (x64, arm64), and Windows (x64) with `SHA256SUMS.txt`.

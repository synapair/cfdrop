# Contributing to CF Drop

Thank you for considering contributing to **CF Drop** (`cfdrop`)!

## Design Principles

1. **Strict BYOA (Bring Your Own Account)**: Never transmit user files, OAuth tokens, or Cloudflare API tokens to any external third-party server.
2. **Zero Runtime Dependencies**: Keep `dependencies` empty in root `package.json` so the CLI and Core SDK remain auditable, fast, and self-contained.
3. **Unified Naming**:
   - Human-facing display name: **`CF Drop`** (`APP_DISPLAY_NAME` in `src/shared/constants.ts`).
   - Package, CLI binary, and default Cloudflare Worker / R2 / KV name: **`cfdrop`** (`APP_NAME` in `src/shared/constants.ts`).
4. **Strict i18n Isolation**: Never place Japanese or CJK text outside `*i18n*` paths (`src/shared/app-i18n/`, `src/cli/i18n/`, `src/worker/i18n/`, `docs/i18n/`). Run `npm run verify` to check automatically.
5. **Core / Presentation Separation**: Keep Cloudflare API, OAuth, upload, and deployment logic inside `src/core/` without coupling to `stdout`, `stdin`, or `process.exit`, so Desktop and Web UIs reuse it cleanly.
6. **TypeScript Erasable Syntax**: Maintain `erasableSyntaxOnly: true` compatibility so files run natively on Node.js 22.18+ / 24+, compile cleanly via `tsc`, and bundle cleanly via Bun and `esbuild`.

## Development Setup

```bash
# 1. Install devDependencies
npm install

# 2. Run repository audit, workspace typechecks, and tests
npm run check

# 3. Run CLI or live-reload Web UI directly from source
npm start
npm run dev:web

# 4. Build Worker bundle, CLI, Web UI, desktop app, and standalone binaries
npm run build:all
npm run build:bin
```

The Desktop and Web UI (`src/ui/`) is styled with Tailwind CSS v4. See "UI Styling" in
`docs/ARCHITECTURE.md` for where tokens and components live, and run `npm run format:ui`
before committing UI changes so class lists stay consistently ordered.

## Adding a New Language (i18n)

1. Add the language code to `SUPPORTED_LOCALES` and `LOCALE_INFO` in `src/shared/i18n.ts`. Keep `en` first and the other codes in alphabetical order; this order is used in every language menu and README.
2. Create `src/cli/i18n/<code>.ts` implementing `CliMessages` (using `src/cli/i18n/en.ts` as reference) and register it in `src/cli/i18n/index.ts`.
3. Create `src/shared/app-i18n/<code>.ts` for the shared Desktop/Web UI (using `src/shared/app-i18n/en.ts` as reference) and register it in `src/shared/app-i18n/index.ts`.
4. Create `src/worker/i18n/<code>.ts` for the Cloudflare Worker edge HTML pages, register it in `src/worker/i18n/index.ts`, and rebuild the Worker bundle via `npm run build:worker`.
5. Optionally add `docs/i18n/README.<code>.md` (a full translation of `README.md`, same sections). Link it from `README.md` with an English (ASCII) label and from every translated README with its native name, in the same position as in `SUPPORTED_LOCALES`.
6. Run `npm run check` — automated tests verify 100% key and `{placeholder}` parity across all CLI, App UI, and Worker catalogs!

## Pull Requests

1. Fork the repository and create a branch from `main`.
2. Keep each pull request focused on one change, and add or update tests where it makes sense.
3. Run `npm run check` (and `npm run format:ui` if you touched `src/ui/`).
4. Describe what changed and why in the pull request template.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`, ...).

## Reporting Bugs and Requesting Features

Use the [issue forms](https://github.com/synapair/cfdrop/issues/new/choose). Please redact Account IDs, tokens, and private URLs from logs.

## Security

Do not open public issues for vulnerabilities. See [`SECURITY.md`](./SECURITY.md).

# Contributing to CF Drop

Thanks for wanting to help with **CF Drop** (`cfdrop`). This page covers the few rules the code follows and how to get a change merged.

## Ground Rules

1. **Files stay in the user's account.** Never send user files, OAuth tokens, or Cloudflare API tokens anywhere except the Cloudflare API and the user's own Worker.
2. **No runtime dependencies.** Keep `dependencies` empty in the root `package.json`. Installing the CLI then pulls in only this repository's code, which anyone can read through in an afternoon.
3. **Two names.**
   - Human-facing display name: **`CF Drop`** (`APP_DISPLAY_NAME` in `src/shared/constants.ts`).
   - Package, CLI binary, and default Cloudflare Worker / R2 / KV name: **`cfdrop`** (`APP_NAME` in `src/shared/constants.ts`).
4. **Translations live in i18n folders.** Japanese and other CJK text goes only under `*i18n*` paths (`src/shared/app-i18n/`, `src/cli/i18n/`, `src/worker/i18n/`, `docs/i18n/`). `npm run verify` checks this.
5. **Core code doesn't touch the terminal.** Keep Cloudflare API, OAuth, upload, and deploy logic in `src/core/`, without `stdout`, `stdin`, or `process.exit`, so the desktop app and the web UI can call it too.
6. **Erasable TypeScript only.** Keep `erasableSyntaxOnly: true` passing (no enums, namespaces, or constructor parameter properties). Node.js 22.18+ can then run the `.ts` files directly, and `tsc`, Bun, and `esbuild` build them without extra setup.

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
6. Run `npm run check`. The tests fail if any CLI, app, or Worker catalog is missing a key or a `{placeholder}` that the English one has.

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

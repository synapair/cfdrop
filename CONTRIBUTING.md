# Contributing to cf-drop

Thank you for considering contributing to **cf-drop**!

## Design Principles

1. **Strict BYOA (Bring Your Own Account)**: Never transmit user files, OAuth tokens, or Cloudflare API tokens to any external third-party server.
2. **Zero Runtime Dependencies**: Keep `dependencies` empty in `package.json` so the tool remains auditable, fast, and self-contained.
3. **Core / Presentation Separation**: Keep all Cloudflare API, OAuth, upload, and deployment logic inside `src/core/` without coupling to stdout, stdin, or `process.exit`, so GUI and Web UI frontends can reuse it directly.
4. **TypeScript Erasable Syntax**: Keep `erasableSyntaxOnly: true` compatibility so files run natively on Node.js 22.18+ / 24+, compile cleanly via `tsc`, and bundle cleanly via Bun.

## Development Setup

```bash
# 1. Install devDependencies (TypeScript, @types/node, Bun)
npm install

# 2. Run typecheck and full test suite
npm run typecheck
npm test

# 3. Run CLI directly from TypeScript source
npm start

# 4. Build dist/ (JS + .d.ts) and standalone cross-OS binaries
npm run build
npm run build:bin
```

## Adding a New Language (i18n)

1. Add the language code to `SUPPORTED_LOCALES` and `LOCALE_INFO` in `src/shared/i18n.ts`.
2. Create `src/cli/i18n/<code>.ts` implementing `CliMessages` (with `src/cli/i18n/en.ts` as the canonical reference) and register it in `src/cli/i18n/index.ts`.
3. Add the corresponding HTML page strings to `GATEWAY_STRINGS` in `src/worker/gateway.ts`.
4. Run `npm test` — `tests/i18n.test.ts` automatically verifies 100% key parity and `{placeholder}` parity across all locales!

## Security Disclosures

Please do not open public GitHub issues for suspected security vulnerabilities (such as authentication bypasses or token leakage). Report them privately to the repository maintainer.

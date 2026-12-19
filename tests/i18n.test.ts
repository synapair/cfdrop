import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CLI_CATALOGS, createTranslator } from "../src/cli/i18n/index.ts";
import { runCli } from "../src/cli/index.ts";
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  normalizeLocale,
  parseAcceptLanguage,
} from "../src/shared/i18n.ts";
import gateway from "../src/worker/gateway.ts";
import type { GatewayEnv } from "../src/worker/gateway.ts";
import { WORKER_CATALOGS } from "../src/worker/i18n/index.ts";

function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{([a-zA-Z0-9_]+)\}/g) ?? [];
  return [...new Set(matches)].sort();
}

describe("shared/i18n", () => {
  it("uses English (en) as default base locale and normalizes regional codes", () => {
    assert.equal(DEFAULT_LOCALE, "en");
    assert.equal(normalizeLocale(undefined), "en");
    assert.equal(normalizeLocale(""), "en");
    assert.equal(normalizeLocale("unknown-XX"), "en");
    assert.equal(normalizeLocale("en-US"), "en");
    assert.equal(normalizeLocale("ja-JP"), "ja");
    assert.equal(normalizeLocale("zh_CN"), "zh");
    assert.equal(normalizeLocale("ko-KR"), "ko");
    assert.equal(normalizeLocale("es-MX"), "es");
    assert.equal(normalizeLocale("fr-FR"), "fr");
    assert.equal(normalizeLocale("de-DE"), "de");
  });

  it("parses Accept-Language headers respecting quality weights", () => {
    assert.equal(parseAcceptLanguage(null), "en");
    assert.equal(parseAcceptLanguage("fr-CA,fr;q=0.9,en;q=0.8"), "fr");
    assert.equal(parseAcceptLanguage("it-IT,es;q=0.7,de;q=0.9"), "de");
    assert.equal(parseAcceptLanguage("pt-BR;q=0.9,*;q=0.5", "ja"), "ja");
  });
});

describe("cli/i18n catalogs", () => {
  it("ensures 100% key and placeholder parity across all supported locales", () => {
    const base = CLI_CATALOGS.en;
    const baseKeys = Object.keys(base).sort();

    for (const locale of SUPPORTED_LOCALES) {
      const catalog = CLI_CATALOGS[locale];
      assert.ok(catalog, `Missing catalog for ${locale}`);
      const localeKeys = Object.keys(catalog).sort();
      assert.deepEqual(localeKeys, baseKeys, `Key mismatch in locale "${locale}"`);

      for (const key of baseKeys as Array<keyof typeof base>) {
        assert.ok(catalog[key].trim().length > 0, `Empty translation for ${locale}.${key}`);
        assert.deepEqual(
          extractPlaceholders(catalog[key]),
          extractPlaceholders(base[key]),
          `Placeholder mismatch for ${locale}.${key}`,
        );
      }
    }
  });

  it("interpolates parameters and switches CLI --help language via --lang and CFDROP_LANG", async () => {
    const tJa = createTranslator("ja");
    assert.match(tJa("menu.uploadHintReady", { worker: "my-w" }), /my-w/);

    // Default CLI --help should be English
    const enOut: string[] = [];
    await runCli(["--help"], {
      isTTY: false,
      env: {},
      globalConfigPath: "/nonexistent/cfdrop-config.json",
      stdout: (s) => enOut.push(s),
    });
    assert.match(enOut.join("\n"), /Usage:/);
    assert.match(enOut.join("\n"), /Upload Options:/);

    // --lang fr switches to French
    const frOut: string[] = [];
    await runCli(["--help", "--lang", "fr"], {
      isTTY: false,
      env: {},
      globalConfigPath: "/nonexistent/cfdrop-config.json",
      stdout: (s) => frOut.push(s),
    });
    assert.match(frOut.join("\n"), /Utilisation :/);

    // CFDROP_LANG=es switches to Spanish (and legacy CF_DROP_LANG remains supported)
    const esOut: string[] = [];
    await runCli(["--help"], {
      isTTY: false,
      env: { CFDROP_LANG: "es" },
      globalConfigPath: "/nonexistent/cfdrop-config.json",
      stdout: (s) => esOut.push(s),
    });
    assert.match(esOut.join("\n"), /Uso:/);

    const deOut: string[] = [];
    await runCli(["--help"], {
      isTTY: false,
      env: { CF_DROP_LANG: "de" },
      globalConfigPath: "/nonexistent/cfdrop-config.json",
      stdout: (s) => deOut.push(s),
    });
    assert.match(deOut.join("\n"), /Verwendung:/);
  });
});

describe("worker/gateway i18n", () => {
  it("ensures 100% key and placeholder parity across all worker locales", () => {
    const base = WORKER_CATALOGS.en;
    const baseKeys = Object.keys(base).sort();

    for (const locale of SUPPORTED_LOCALES) {
      const catalog = WORKER_CATALOGS[locale];
      assert.ok(catalog, `Missing worker catalog for ${locale}`);
      assert.deepEqual(Object.keys(catalog).sort(), baseKeys, `Key mismatch in worker locale "${locale}"`);
      for (const key of baseKeys as Array<keyof typeof base>) {
        assert.ok(catalog[key].trim().length > 0, `Empty worker translation for ${locale}.${key}`);
        assert.deepEqual(
          extractPlaceholders(catalog[key]),
          extractPlaceholders(base[key]),
          `Placeholder mismatch in worker ${locale}.${key}`,
        );
      }
    }
  });

  it("renders root status page in English by default and negotiates major languages via Accept-Language", async () => {
    const env: GatewayEnv = {
      META_KV: {
        get: async () => null,
        put: async () => {},
        delete: async () => {},
        list: async () => ({ keys: [], list_complete: true }),
      },
      FILES_BUCKET: {
        get: async () => null,
        head: async () => null,
      },
      AUTH_SECRET: "secret",
    };
    const ctx = { waitUntil() {} };

    const checks: Array<[string | null, (typeof SUPPORTED_LOCALES)[number]]> = [
      [null, "en"],
      ["ja-JP,ja;q=0.9", "ja"],
      ["zh-CN,zh;q=0.9", "zh"],
      ["ko-KR,ko;q=0.9", "ko"],
      ["es-ES,es;q=0.9", "es"],
      ["fr-FR,fr;q=0.9", "fr"],
      ["de-DE,de;q=0.9", "de"],
    ];

    for (const [acceptLang, expectedLang] of checks) {
      const headers = acceptLang ? { "Accept-Language": acceptLang } : undefined;
      const res = await gateway.fetch(
        new Request("https://drop.workers.dev/", { headers }),
        env,
        ctx,
      );
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("Vary"), "Accept-Language");
      const html = await res.text();
      assert.match(html, new RegExp(`<html lang="${expectedLang}">`));
      assert.ok(
        html.includes(WORKER_CATALOGS[expectedLang].rootDesc),
        `Expected root page to contain ${expectedLang}.rootDesc`,
      );
    }
  });
});

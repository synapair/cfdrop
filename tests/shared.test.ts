import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hashPassword, verifyPassword } from "../src/shared/crypto.ts";
import { detectFileCategory, detectMimeType } from "../src/shared/mime.ts";
import {
  generateRandomSlug,
  normalizeSlug,
  parseCacheControl,
  parseExpiration,
  slugifyFileName,
} from "../src/shared/parse.ts";
import { normalizeCustomDomain, validateSettingsInput } from "../src/shared/validation.ts";

describe("shared/parse", () => {
  it("parses cache presets, seconds, and raw Cache-Control directives", () => {
    assert.equal(parseCacheControl("no-store"), "no-store");
    assert.equal(parseCacheControl("0"), "no-store");
    assert.equal(parseCacheControl("1h"), "public, max-age=3600");
    assert.equal(parseCacheControl("1d"), "public, max-age=86400");
    assert.equal(parseCacheControl("7d"), "public, max-age=604800");
    assert.equal(parseCacheControl("120"), "public, max-age=120");
    assert.equal(
      parseCacheControl("public, max-age=600, immutable"),
      "public, max-age=600, immutable",
    );
    assert.throws(() => parseCacheControl("invalid-preset"));
    assert.throws(() => parseCacheControl("max-age=10\r\nX-Injected: 1"));
  });

  it("parses expiration durations and ISO timestamps", () => {
    const fixedNow = new Date("2026-06-01T00:00:00.000Z");
    assert.equal(parseExpiration("1h", fixedNow), "2026-06-01T01:00:00.000Z");
    assert.equal(parseExpiration("24h", fixedNow), "2026-06-02T00:00:00.000Z");
    assert.equal(parseExpiration("7d", fixedNow), "2026-06-08T00:00:00.000Z");
    assert.equal(
      parseExpiration("2026-12-31T23:59:59Z", fixedNow),
      "2026-12-31T23:59:59.000Z",
    );
    assert.throws(() => parseExpiration("2026-05-01T00:00:00Z", fixedNow));
    assert.throws(() => parseExpiration("not-a-date", fixedNow));
  });

  it("normalizes slugs and rejects unsafe paths", () => {
    assert.equal(normalizeSlug("/docs/report.pdf/"), "docs/report.pdf");
    assert.equal(normalizeSlug("hello"), "hello");
    assert.throws(() => normalizeSlug(""));
    assert.throws(() => normalizeSlug("../secret"));
    assert.throws(() => normalizeSlug("_health"));
    assert.throws(() => normalizeSlug("foo bar"));
  });

  it("generates random URL-safe slugs", () => {
    const slug = generateRandomSlug(10);
    assert.equal(slug.length, 10);
    assert.match(slug, /^[a-z0-9]+$/);
  });
});

describe("shared/mime", () => {
  it("detects common MIME types and falls back to application/octet-stream", () => {
    assert.equal(detectMimeType("index.html"), "text/html; charset=utf-8");
    assert.equal(detectMimeType("photo.PNG"), "image/png");
    assert.equal(detectMimeType("spec.pdf"), "application/pdf");
    assert.equal(detectMimeType("data.json"), "application/json; charset=utf-8");
    assert.equal(detectMimeType("README"), "application/octet-stream");
  });

  it("classifies files into semantic visual categories", () => {
    assert.equal(detectFileCategory("image/png", "photo.png"), "image");
    assert.equal(detectFileCategory("application/octet-stream", "photo.webp"), "image");
    assert.equal(detectFileCategory("video/mp4", "clip.mp4"), "video");
    assert.equal(detectFileCategory("audio/mpeg", "song.mp3"), "audio");
    assert.equal(detectFileCategory("application/pdf", "spec.pdf"), "document");
    assert.equal(detectFileCategory("application/gzip", "bundle.tar.gz"), "archive");
    assert.equal(detectFileCategory("text/typescript", "index.ts"), "code");
    assert.equal(detectFileCategory("text/markdown; charset=utf-8", "notes.md"), "document");
    assert.equal(detectFileCategory("application/octet-stream", "blob.bin"), "binary");
  });
});

describe("shared/crypto", () => {
  it("hashes and verifies passwords with salted PBKDF2-SHA256", async () => {
    const hash1 = await hashPassword("super-secret-pass");
    const hash2 = await hashPassword("super-secret-pass");

    assert.ok(hash1.startsWith("pbkdf2_sha256$100000$"));
    assert.ok(!hash1.includes("super-secret-pass"));
    assert.notEqual(hash1, hash2, "each hash should have a unique random salt");

    assert.equal(await verifyPassword("super-secret-pass", hash1), true);
    assert.equal(await verifyPassword("wrong-password", hash1), false);
    assert.equal(await verifyPassword("super-secret-pass", "invalid$hash"), false);
  });
});

describe("shared/slugifyFileName", () => {
  it("turns any file name into a segment normalizeSlug accepts", () => {
    assert.equal(slugifyFileName("My Report (final).pdf"), "My-Report-(final).pdf");
    assert.equal(slugifyFileName("a?b#c%d\\e/f.txt"), "a-b-c-d-e-f.txt");
    assert.equal(slugifyFileName("..secret..txt"), "secret.txt");
    assert.equal(slugifyFileName("   "), "file");
    for (const name of [
      "My Report.pdf",
      "100% done?.png",
      "../../etc/passwd",
      "\u5199\u771f 1.jpg",
    ]) {
      assert.doesNotThrow(() => normalizeSlug(`docs/${slugifyFileName(name)}`), name);
    }
  });
});

describe("shared/validation", () => {
  it("normalizes custom domains and rejects unsafe ones", () => {
    assert.equal(normalizeCustomDomain(""), "");
    assert.equal(normalizeCustomDomain("files.example.com"), "https://files.example.com");
    assert.equal(normalizeCustomDomain("https://files.example.com/"), "https://files.example.com");
    assert.equal(normalizeCustomDomain("javascript:alert(1)"), null);
    assert.equal(normalizeCustomDomain("https://files.example.com/path"), null);
    assert.equal(normalizeCustomDomain("https://user:pass@files.example.com"), null);
  });

  it("reports field errors as i18n keys", () => {
    assert.deepEqual(validateSettingsInput({ accountId: "0123456789abcdef0123456789abcdef" }), {});
    const errors = validateSettingsInput({
      accountId: "acc-123",
      workerName: "Bad Name!!",
      customDomain: "javascript:alert(1)",
      language: "xx" as never,
    });
    assert.equal(errors.accountId, "settings.accountIdInvalid");
    assert.equal(errors.workerName, "field.worker.invalid");
    assert.equal(errors.customDomain, "settings.customDomainInvalid");
    assert.equal(errors.language, "settings.languageInvalid");
  });
});

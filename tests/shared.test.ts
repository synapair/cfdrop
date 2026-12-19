import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hashPassword, verifyPassword } from "../src/shared/crypto.ts";
import { detectFileCategory, detectMimeType } from "../src/shared/mime.ts";
import {
  generateRandomSlug,
  normalizeSlug,
  parseCacheControl,
  parseExpiration,
} from "../src/shared/parse.ts";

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

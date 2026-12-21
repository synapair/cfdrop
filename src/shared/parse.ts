/**
 * Parsing and normalization helpers for CLI options and Core SDK inputs:
 * - Cache-Control presets & seconds (`no-store`, `1h`, `1d`, `7d`, `3600`, raw directives)
 * - Expiration durations & ISO-8601 datetimes (`30m`, `1h`, `24h`, `7d`, `2026-12-31T00:00:00Z`)
 * - Public slug normalization & URL-safe random slug generation
 */

const UNIT_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 60 * 60,
  d: 60 * 60 * 24,
  w: 60 * 60 * 24 * 7,
  y: 60 * 60 * 24 * 365,
};

const SLUG_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // Ambiguous chars (0/o/1/l/i) omitted

/**
 * Parse a shorthand duration string such as `30m`, `1h`, `24h`, `7d`, `2w` into seconds.
 * Returns `null` if the string does not match the duration format.
 */
export function parseDurationToSeconds(input: string): number | null {
  const trimmed = input.trim().toLowerCase();
  const match = /^(\d+)(s|m|h|d|w|y)$/.exec(trimmed);
  if (!match) {
    return null;
  }
  const value = Number(match[1]);
  const unit = match[2]!;
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return value * UNIT_SECONDS[unit]!;
}

/**
 * Convert a `--cache` option value into a valid HTTP `Cache-Control` header string.
 *
 * Supported formats:
 * - `no-store`, `no-cache`, `private`
 * - Duration presets: `30s`, `5m`, `1h`, `1d`, `7d`, `30d`, `1y` -> `public, max-age=<sec>`
 * - Integer seconds: `0` -> `no-store`, `3600` -> `public, max-age=3600`
 * - Raw Cache-Control directives containing `=` or `,` (e.g. `public, max-age=600, immutable`)
 */
export function parseCacheControl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Cache control value must not be empty.");
  }

  const lower = trimmed.toLowerCase();
  if (lower === "no-store" || lower === "none" || lower === "0") {
    return "no-store";
  }
  if (lower === "no-cache") {
    return "no-cache";
  }

  // Pure integer seconds
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return `public, max-age=${seconds}`;
  }

  // Shorthand duration (e.g., 1h, 1d, 7d)
  const durationSeconds = parseDurationToSeconds(trimmed);
  if (durationSeconds !== null) {
    return `public, max-age=${durationSeconds}`;
  }

  // Raw Cache-Control directive passthrough (basic safety validation against header injection)
  if (/[\r\n]/.test(trimmed)) {
    throw new Error("Invalid Cache-Control header: newline characters are not allowed.");
  }
  if (trimmed.includes("=") || trimmed.includes(",")) {
    return trimmed;
  }

  throw new Error(
    `Invalid cache option "${input}". Use "no-store", seconds (e.g. 3600), duration (e.g. 1h, 1d, 7d), or a raw Cache-Control header.`,
  );
}

/**
 * Parse an `--expires` value (duration like `1h`, `24h`, `7d` OR an ISO-8601 datetime)
 * into an ISO-8601 UTC timestamp string.
 */
export function parseExpiration(input: string, now: Date = new Date()): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Expiration value must not be empty.");
  }

  const durationSeconds = parseDurationToSeconds(trimmed);
  if (durationSeconds !== null) {
    const target = new Date(now.getTime() + durationSeconds * 1000);
    return target.toISOString();
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) {
    throw new Error(
      `Invalid expires option "${input}". Use a duration (e.g. 1h, 24h, 7d) or an ISO-8601 datetime (e.g. 2026-12-31T23:59:59Z).`,
    );
  }

  if (parsedMs <= now.getTime()) {
    throw new Error(`Expiration timestamp "${trimmed}" must be in the future.`);
  }

  return new Date(parsedMs).toISOString();
}

/**
 * Normalize and validate a public slug (e.g., "/docs/report.pdf/" -> "docs/report.pdf").
 */
export function normalizeSlug(raw: string): string {
  const trimmed = raw.trim().replace(/^\/+/, "").replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("Slug must not be empty.");
  }
  if (trimmed.includes("..") || trimmed.includes("\\") || /[\s?#%]/.test(trimmed)) {
    throw new Error(
      `Invalid slug "${raw}". Avoid "..", backslashes, whitespace, "?", "#", and "%".`,
    );
  }
  if (trimmed.startsWith("_cfdrop/") || trimmed === "_health") {
    throw new Error(`Slug "${raw}" uses a reserved gateway path prefix.`);
  }
  return trimmed;
}

/**
 * Turns a file name into a slug segment that `normalizeSlug` accepts: whitespace and the
 * characters it rejects (`? # % \\ /`) become hyphens, and ".." collapses to ".".
 * Letters in any script are kept (they are percent-encoded in the URL).
 */
export function slugifyFileName(fileName: string): string {
  const cleaned = fileName
    .normalize("NFC")
    .replace(/[\s?#%\\/]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  return cleaned || "file";
}

/**
 * Generate a URL-safe random slug (default 8 chars, ~40 bits of entropy).
 */
export function generateRandomSlug(length: number = 8): string {
  const randomBytes = new Uint8Array(length);
  crypto.getRandomValues(randomBytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += SLUG_ALPHABET[randomBytes[i]! % SLUG_ALPHABET.length];
  }
  return out;
}

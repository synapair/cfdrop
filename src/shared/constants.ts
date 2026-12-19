/**
 * Canonical product identity and resource defaults for CF Drop (`cfdrop`).
 *
 * - Display name (human-facing UI, window titles, HTML titles, app bundles): `CF Drop`
 * - Embedded name (CLI command, npm package, default Worker/R2/KV resources): `cfdrop`
 */

export const APP_DISPLAY_NAME = "CF Drop" as const;
export const APP_NAME = "cfdrop" as const;
export const APP_VERSION = "0.2.0" as const;

/** Default Cloudflare resource & Worker settings. */
export const DEFAULTS = {
  WORKER_NAME: APP_NAME,
  R2_BUCKET_NAME: APP_NAME,
  KV_NAMESPACE_TITLE: APP_NAME,
  SITE_TITLE: APP_DISPLAY_NAME,
  CACHE_CONTROL: "public, max-age=3600",
  COMPATIBILITY_DATE: "2025-01-01",
  COOKIE_NAME: "cfdrop_auth",
  LEGACY_COOKIE_NAME: "cf_drop_auth",
  AUTH_COOKIE_TTL_SECONDS: 60 * 60 * 24, // 24 hours
  TRACK_EVENT_TTL_SECONDS: 60 * 60 * 24 * 30, // 30 days
  TRACK_SUMMARY_RECENT_LIMIT: 20,
  GATEWAY_VERSION: APP_VERSION,
} as const;

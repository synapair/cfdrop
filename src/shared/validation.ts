/**
 * Validation shared by the settings UI (inline errors) and the core service (which rejects
 * bad values before they reach a config file).
 */

import { SUPPORTED_LOCALES } from "./i18n.ts";
import type { SettingsUpdateInput } from "./adapter.ts";
import { isValidR2BucketName, isValidWorkerName } from "./upload-helpers.ts";

/** Only web links may be opened; this keeps `javascript:`, `file:`, and custom schemes out. */
export function isSafeWebUrl(rawUrl: string): boolean {
  try {
    const { protocol } = new URL(rawUrl);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Normalizes a custom domain to an origin such as `https://files.example.com`.
 * A bare host gets `https://`. Returns `null` when the value is not a usable web origin.
 * An empty value stays empty (no custom domain).
 */
export function normalizeCustomDomain(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (url.pathname !== "/" && url.pathname !== "") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Cloudflare account IDs are 32 lowercase hex characters. */
export function isValidAccountId(id: string): boolean {
  return /^[0-9a-f]{32}$/i.test(id.trim());
}

/** Settings fields that can be invalid, mapped to the i18n key of their error message. */
export type SettingsFieldErrors = Partial<
  Record<"accountId" | "workerName" | "r2BucketName" | "customDomain" | "language", string>
>;

/** Returns an error (as an i18n key) for every invalid field in a settings update. */
export function validateSettingsInput(input: SettingsUpdateInput): SettingsFieldErrors {
  const errors: SettingsFieldErrors = {};
  if (
    input.accountId !== undefined &&
    input.accountId.trim() &&
    !isValidAccountId(input.accountId)
  ) {
    errors.accountId = "settings.accountIdInvalid";
  }
  if (
    input.workerName !== undefined &&
    input.workerName.trim() &&
    !isValidWorkerName(input.workerName)
  ) {
    errors.workerName = "field.worker.invalid";
  }
  if (
    input.r2BucketName !== undefined &&
    input.r2BucketName.trim() &&
    !isValidR2BucketName(input.r2BucketName)
  ) {
    errors.r2BucketName = "settings.r2BucketInvalid";
  }
  if (input.customDomain !== undefined && normalizeCustomDomain(input.customDomain) === null) {
    errors.customDomain = "settings.customDomainInvalid";
  }
  if (
    input.language !== undefined &&
    !(SUPPORTED_LOCALES as readonly string[]).includes(input.language)
  ) {
    errors.language = "settings.languageInvalid";
  }
  return errors;
}

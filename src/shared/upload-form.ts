/**
 * State and rules of the upload form ("Destination & URL", "Cache & Expiration", "Security &
 * Analytics"). Shared by the web UI and the native apps, so every client validates the same way
 * and turns the same choices into the same upload options.
 */

import type { AppMessageKey } from "./app-i18n/index.ts";
import { DEFAULTS } from "./constants.ts";
import { generateRandomSlug, normalizeSlug, slugifyFileName } from "./parse.ts";
import { CACHE_PRESETS, isValidWorkerName } from "./upload-helpers.ts";
import type { ExpirationPresetId } from "./upload-helpers.ts";

export interface UploadFormState {
  workerName: string;
  customWorkerMode: boolean;
  slugMode: "auto" | "custom";
  autoSlugPreview: string;
  customSlug: string;
  cachePreset: "no-store" | "1h" | "1d" | "7d" | "30d" | "custom";
  customCacheHeader: string;
  expirationPreset: ExpirationPresetId;
  /** Any date string `Date.parse` accepts: local `YYYY-MM-DDTHH:mm` or ISO-8601. */
  customExpiresLocal: string;
  passwordEnabled: boolean;
  password: string;
  trackingEnabled: boolean;
}

export function createInitialUploadFormState(defaults: {
  workerName: string;
  defaultCache: string;
  defaultTrack: boolean;
}): UploadFormState {
  const matchedPreset = CACHE_PRESETS.find((p) => p.value === defaults.defaultCache);
  return {
    workerName: defaults.workerName || DEFAULTS.WORKER_NAME,
    customWorkerMode: false,
    slugMode: "auto",
    autoSlugPreview: generateRandomSlug(8),
    customSlug: "",
    cachePreset: matchedPreset ? matchedPreset.id : "custom",
    customCacheHeader: matchedPreset ? "" : defaults.defaultCache,
    expirationPreset: "never",
    customExpiresLocal: "",
    passwordEnabled: false,
    password: "",
    trackingEnabled: defaults.defaultTrack,
  };
}

export function resolveUploadFormValues(state: UploadFormState): {
  cacheValue: string;
  expiresValue?: string;
  passwordValue?: string;
  slugValue?: string;
} {
  const cacheValue =
    state.cachePreset === "custom" ? state.customCacheHeader.trim() || "1h" : state.cachePreset;

  let expiresValue: string | undefined;
  if (state.expirationPreset === "custom") {
    if (state.customExpiresLocal) {
      const parsed = new Date(state.customExpiresLocal);
      if (!Number.isNaN(parsed.getTime())) {
        expiresValue = parsed.toISOString();
      }
    }
  } else if (state.expirationPreset !== "never") {
    expiresValue = state.expirationPreset;
  }

  return {
    cacheValue,
    ...(expiresValue ? { expiresValue } : {}),
    ...(state.passwordEnabled && state.password.trim() ? { passwordValue: state.password } : {}),
    ...(state.slugMode === "custom" && state.customSlug.trim()
      ? { slugValue: state.customSlug.trim() }
      : { slugValue: state.autoSlugPreview }),
  };
}

/** Error for the custom slug field while typing, or null. An empty field is not an error yet. */
export function customSlugError(state: UploadFormState): AppMessageKey | null {
  if (state.slugMode !== "custom" || !state.customSlug.trim()) return null;
  try {
    normalizeSlug(state.customSlug);
    return null;
  } catch {
    return "field.slug.invalid";
  }
}

/** True when a chosen expiration date is unreadable or not in the future. */
export function isPastCustomExpiry(state: UploadFormState, now: number = Date.now()): boolean {
  if (state.expirationPreset !== "custom" || !state.customExpiresLocal) return false;
  const ms = Date.parse(state.customExpiresLocal);
  return Number.isNaN(ms) || ms <= now;
}

/** The first reason the form cannot be submitted (as an i18n key), or null when it can. */
export function validateUploadForm(
  state: UploadFormState,
  fileCount: number,
): AppMessageKey | null {
  if (fileCount === 0) return "upload.noFileSelected";
  if (!isValidWorkerName(state.workerName)) return "field.worker.invalid";
  const slugError = customSlugError(state);
  if (slugError) return slugError;
  if (
    state.expirationPreset === "custom" &&
    (!state.customExpiresLocal || isPastCustomExpiry(state))
  ) {
    return "field.expires.invalidFuture";
  }
  if (state.passwordEnabled && !state.password.trim()) return "field.password.required";
  return null;
}

/**
 * Slug for one file of an upload. A single file uses the form's slug as is; with several files a
 * custom slug becomes a folder prefix, and otherwise each file gets its own random slug.
 */
export function slugForUpload(
  state: UploadFormState,
  fileName: string,
  fileCount: number,
): string | undefined {
  if (fileCount === 1) return resolveUploadFormValues(state).slugValue;
  if (state.slugMode === "custom" && state.customSlug.trim()) {
    return `${normalizeSlug(state.customSlug)}/${slugifyFileName(fileName)}`;
  }
  return generateRandomSlug(8);
}

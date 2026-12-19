import React, { useMemo, useState } from "react";
import {
  CACHE_PRESETS,
  DEFAULTS,
  buildPublicUrl,
  generatePassphrase,
  generateRandomSlug,
  isValidWorkerName,
  normalizeSlug,
} from "../../../shared/index.ts";
import type {
  ExpirationPresetId,
  WorkerDiscoveryResult,
} from "../../../shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { LockIcon, RefreshIcon } from "./Icons.tsx";
import { Button, SegmentedControl, ToggleSwitch } from "./Primitives.tsx";

export interface UploadFormState {
  workerName: string;
  customWorkerMode: boolean;
  slugMode: "auto" | "custom";
  autoSlugPreview: string;
  customSlug: string;
  cachePreset: "no-store" | "1h" | "1d" | "7d" | "30d" | "custom";
  customCacheHeader: string;
  expirationPreset: ExpirationPresetId;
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
    ...(state.passwordEnabled && state.password.trim()
      ? { passwordValue: state.password }
      : {}),
    ...(state.slugMode === "custom" && state.customSlug.trim()
      ? { slugValue: state.customSlug.trim() }
      : { slugValue: state.autoSlugPreview }),
  };
}

export function UploadOptionsForm({
  state,
  onChange,
  workerDiscovery,
  loadingWorkers,
  onRefreshWorkers,
  stagedFileCount,
  disabled = false,
}: {
  state: UploadFormState;
  onChange: (patch: Partial<UploadFormState>) => void;
  workerDiscovery: WorkerDiscoveryResult;
  loadingWorkers: boolean;
  onRefreshWorkers: () => void;
  stagedFileCount: number;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [showPassword, setShowPassword] = useState(false);

  const workerNames = useMemo(
    () => workerDiscovery.workers.map((w) => w.name),
    [workerDiscovery.workers],
  );
  const isKnownWorker = workerNames.includes(state.workerName);
  const showCustomWorkerInput = state.customWorkerMode || !isKnownWorker;
  const workerInvalid =
    state.workerName.trim().length > 0 && !isValidWorkerName(state.workerName);

  const previewBaseUrl = useMemo(() => {
    if (workerDiscovery.customDomain) {
      return workerDiscovery.customDomain.replace(/\/+$/, "");
    }
    const sub = workerDiscovery.subdomain || "<subdomain>";
    return `https://${state.workerName.trim() || DEFAULTS.WORKER_NAME}.${sub}.workers.dev`;
  }, [workerDiscovery.customDomain, workerDiscovery.subdomain, state.workerName]);

  const slugError = useMemo(() => {
    if (state.slugMode !== "custom" || !state.customSlug.trim()) return null;
    try {
      normalizeSlug(state.customSlug);
      return null;
    } catch {
      return t("field.slug.invalid");
    }
  }, [state.slugMode, state.customSlug, t]);

  const activeSlug =
    state.slugMode === "custom"
      ? state.customSlug.trim().replace(/^\/+/, "") || "<slug>"
      : state.autoSlugPreview;

  const fullPreviewUrl = buildPublicUrl(previewBaseUrl, activeSlug);

  const customExpiresInvalid = useMemo(() => {
    if (state.expirationPreset !== "custom" || !state.customExpiresLocal) return false;
    const ms = Date.parse(state.customExpiresLocal);
    return Number.isNaN(ms) || ms <= Date.now();
  }, [state.expirationPreset, state.customExpiresLocal]);

  return (
    <div className="cf-stack">
      {/* Group 1: Destination & Public URL */}
      <div className="cf-section-group">
        <p className="cf-section-title">{t("section.destination")}</p>

        <div className="cf-field">
          <div className="cf-field-label-row">
            <label className="cf-label" htmlFor="cf-worker-select">
              {t("field.worker.label")}
            </label>
            <Button
              variant="ghost"
              size="sm"
              loading={loadingWorkers}
              disabled={disabled}
              onClick={onRefreshWorkers}
            >
              <RefreshIcon size={13} />
              <span>{t("field.worker.refresh")}</span>
            </Button>
          </div>
          {!showCustomWorkerInput ? (
            <select
              id="cf-worker-select"
              className="cf-select cf-input-mono"
              disabled={disabled}
              value={state.workerName}
              onChange={(ev) => {
                if (ev.target.value === "__custom__") {
                  onChange({ customWorkerMode: true, workerName: "" });
                } else {
                  onChange({ customWorkerMode: false, workerName: ev.target.value });
                }
              }}
            >
              {workerDiscovery.workers.map((w) => (
                <option key={w.name} value={w.name}>
                  {w.name}
                  {w.isConfiguredDefault ? " ★" : ""}
                </option>
              ))}
              <option value="__custom__">{t("field.worker.customOption")}</option>
            </select>
          ) : (
            <div className="cf-input-group">
              <input
                id="cf-worker-select"
                type="text"
                className="cf-input cf-input-mono"
                disabled={disabled}
                placeholder={t("field.worker.placeholder")}
                value={state.workerName}
                onChange={(ev) => onChange({ workerName: ev.target.value.toLowerCase() })}
              />
              {workerNames.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  onClick={() =>
                    onChange({
                      customWorkerMode: false,
                      workerName: workerNames[0] ?? DEFAULTS.WORKER_NAME,
                    })
                  }
                >
                  {t("field.worker.useExisting")}
                </Button>
              )}
            </div>
          )}
          {workerInvalid && <p className="cf-error-text">{t("field.worker.invalid")}</p>}
        </div>

        <div className="cf-field">
          <div className="cf-field-label-row">
            <span className="cf-label">{t("field.slug.label")}</span>
            <SegmentedControl
              value={state.slugMode}
              onChange={(slugMode) => onChange({ slugMode })}
              options={[
                { value: "auto", label: t("field.slug.modeAuto") },
                { value: "custom", label: t("field.slug.modeCustom") },
              ]}
            />
          </div>
          {state.slugMode === "auto" ? (
            <div className="cf-input-group">
              <input
                type="text"
                className="cf-input cf-input-mono"
                readOnly
                value={state.autoSlugPreview}
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={() => onChange({ autoSlugPreview: generateRandomSlug(8) })}
              >
                <RefreshIcon size={13} />
                <span>{t("field.slug.regenerate")}</span>
              </Button>
            </div>
          ) : (
            <input
              type="text"
              className="cf-input cf-input-mono"
              disabled={disabled}
              placeholder={t("field.slug.placeholder")}
              value={state.customSlug}
              onChange={(ev) => onChange({ customSlug: ev.target.value })}
            />
          )}
          {slugError ? (
            <p className="cf-error-text">{slugError}</p>
          ) : stagedFileCount > 1 && state.slugMode === "custom" ? (
            <p className="cf-hint">{t("field.slug.multiHint")}</p>
          ) : null}
          <div className="cf-url-preview" title={fullPreviewUrl}>
            <span className="cf-url-preview-text">
              {previewBaseUrl}/<strong>{activeSlug}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Group 2: Edge Cache & Expiration */}
      <div className="cf-section-group">
        <p className="cf-section-title">{t("section.lifecycle")}</p>

        <div className="cf-field">
          <span className="cf-label">{t("field.cache.label")}</span>
          <SegmentedControl
            value={state.cachePreset}
            disabled={disabled || state.passwordEnabled}
            onChange={(cachePreset) => onChange({ cachePreset })}
            options={[
              { value: "no-store", label: t("field.cache.presetNoStore") },
              { value: "1h", label: t("field.cache.preset1h") },
              { value: "1d", label: t("field.cache.preset1d") },
              { value: "7d", label: t("field.cache.preset7d") },
              { value: "30d", label: t("field.cache.preset30d") },
              { value: "custom", label: t("field.cache.presetCustom") },
            ]}
          />
          {state.cachePreset === "custom" && !state.passwordEnabled && (
            <input
              type="text"
              className="cf-input cf-input-mono"
              disabled={disabled}
              placeholder={t("field.cache.customPlaceholder")}
              value={state.customCacheHeader}
              onChange={(ev) => onChange({ customCacheHeader: ev.target.value })}
            />
          )}
          {state.passwordEnabled && <p className="cf-hint">{t("field.cache.passwordOverride")}</p>}
        </div>

        <div className="cf-field">
          <span className="cf-label">{t("field.expires.label")}</span>
          <SegmentedControl
            value={state.expirationPreset}
            onChange={(expirationPreset) => onChange({ expirationPreset })}
            options={[
              { value: "never", label: t("field.expires.never") },
              { value: "1h", label: t("field.expires.1h") },
              { value: "24h", label: t("field.expires.24h") },
              { value: "7d", label: t("field.expires.7d") },
              { value: "custom", label: t("field.expires.custom") },
            ]}
          />
          {state.expirationPreset === "custom" && (
            <>
              <input
                type="datetime-local"
                className="cf-input cf-input-mono"
                disabled={disabled}
                value={state.customExpiresLocal}
                onChange={(ev) => onChange({ customExpiresLocal: ev.target.value })}
              />
              {customExpiresInvalid && (
                <p className="cf-error-text">{t("field.expires.invalidFuture")}</p>
              )}
            </>
          )}
        </div>
      </div>

      {/* Group 3: Security & Analytics */}
      <div className="cf-section-group">
        <p className="cf-section-title">{t("section.security")}</p>

        <div className="cf-field">
          <ToggleSwitch
            checked={state.passwordEnabled}
            disabled={disabled}
            onChange={(passwordEnabled) => onChange({ passwordEnabled })}
            label={
              <>
                <LockIcon size={14} />
                <span>{t("field.password.label")}</span>
              </>
            }
            description={t("field.password.desc")}
          />
          {state.passwordEnabled && (
            <div className="cf-input-group">
              <input
                type={showPassword ? "text" : "password"}
                className="cf-input cf-input-mono"
                disabled={disabled}
                placeholder={t("field.password.placeholder")}
                value={state.password}
                onChange={(ev) => onChange({ password: ev.target.value })}
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? t("field.password.hide") : t("field.password.show")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={disabled}
                onClick={() => {
                  onChange({ password: generatePassphrase(14) });
                  setShowPassword(true);
                }}
              >
                {t("field.password.generate")}
              </Button>
            </div>
          )}
        </div>

        <ToggleSwitch
          checked={state.trackingEnabled}
          disabled={disabled}
          onChange={(trackingEnabled) => onChange({ trackingEnabled })}
          label={t("field.tracker.label")}
          description={t("field.tracker.desc")}
        />
      </div>
    </div>
  );
}

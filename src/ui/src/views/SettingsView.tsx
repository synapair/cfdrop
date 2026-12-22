import React, { useEffect, useState } from "react";
import { validateSettingsInput } from "../../../shared/index.ts";
import type {
  AppMessageKey,
  CfDropAdapter,
  ConnectionDiagnostics,
  Locale,
  ProgressEvent,
  SafeAccountInfo,
  SafeConfigSnapshot,
  StorageMode,
} from "../../../shared/index.ts";
import { ExternalLinkIcon } from "../components/Icons.tsx";
import {
  Badge,
  Button,
  Card,
  ErrorText,
  Field,
  Hint,
  Input,
  Label,
  PageHeader,
  SegmentedControl,
  Select,
  StatusDot,
} from "../components/ui/index.ts";
import type { BadgeTone } from "../components/ui/index.ts";
import { cn } from "../lib/cn.ts";
import { ProgressStepper } from "../components/ProgressStepper.tsx";
import { useI18n } from "../context/I18nContext.tsx";
import { useTheme } from "../context/ThemeContext.tsx";
import type { ThemePreference } from "../context/ThemeContext.tsx";
import { useToast } from "../context/ToastContext.tsx";

const DIAG_TILE_BORDER: Record<BadgeTone, string> = {
  neutral: "border-border",
  accent: "border-brand-border",
  info: "border-brand-border",
  success: "border-success-border",
  warning: "border-warning-border",
  danger: "border-danger-border",
};

/** One result tile of the "Test connection" diagnostics. */
function DiagnosticTile({
  title,
  tone,
  status,
  children,
}: {
  title: string;
  tone: BadgeTone;
  status: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 rounded-xl border bg-surface px-4 py-3.5",
        DIAG_TILE_BORDER[tone],
      )}
    >
      <div className="flex items-center justify-between gap-2 text-[13px] font-semibold">
        <span>{title}</span>
        <Badge tone={tone}>{status}</Badge>
      </div>
      <div className="font-mono text-xs break-all text-muted-foreground">{children}</div>
    </div>
  );
}

export function SettingsView({
  adapter,
  config,
  accounts,
  authBusy,
  onStartOAuthPkce,
  onStartDeviceFlow,
  onLogout,
  onConfigChanged,
  hosted = false,
}: {
  adapter: CfDropAdapter;
  config: SafeConfigSnapshot;
  accounts: SafeAccountInfo[];
  authBusy: boolean;
  onStartOAuthPkce: () => void;
  onStartDeviceFlow: () => void;
  onLogout: () => void;
  onConfigChanged: (next: SafeConfigSnapshot) => void;
  /** Hosted web app: credentials live in browser storage rather than on disk. */
  hosted?: boolean;
}) {
  const { t, locale, setLocale, supportedLocales, localeInfo } = useI18n();
  const { preference, setPreference } = useTheme();
  const { pushToast } = useToast();

  const [accountId, setAccountId] = useState(config.accountId);
  const [apiToken, setApiToken] = useState("");
  const [workerName, setWorkerName] = useState(config.workerName);
  const [r2BucketName, setR2BucketName] = useState(config.r2BucketName);
  const [kvNamespaceTitle, setKvNamespaceTitle] = useState(config.kvNamespaceTitle);
  const [storageMode, setStorageMode] = useState<StorageMode>(config.storageMode);
  const [customDomain, setCustomDomain] = useState(config.customDomain ?? "");
  const [siteTitle, setSiteTitle] = useState(config.siteTitle);
  const [rotateSecret, setRotateSecret] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [diagnostics, setDiagnostics] = useState<ConnectionDiagnostics | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [deployProgress, setDeployProgress] = useState<ProgressEvent[]>([]);

  useEffect(() => {
    setAccountId(config.accountId);
    setWorkerName(config.workerName);
    setR2BucketName(config.r2BucketName);
    setKvNamespaceTitle(config.kvNamespaceTitle);
    setStorageMode(config.storageMode);
    setCustomDomain(config.customDomain ?? "");
    setSiteTitle(config.siteTitle);
  }, [config]);

  const fieldErrors = validateSettingsInput({ accountId, workerName, r2BucketName, customDomain });
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  /** aria wiring plus the error line for one validated field. */
  const validation = (field: keyof typeof fieldErrors, id: string) => {
    const key = fieldErrors[field];
    return {
      inputProps: key ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {},
      error: key ? <ErrorText id={`${id}-error`}>{t(key as AppMessageKey)}</ErrorText> : null,
    };
  };
  const accountCheck = validation("accountId", "cf-set-account");
  const workerCheck = validation("workerName", "cf-set-worker");
  const domainCheck = validation("customDomain", "cf-set-domain");
  const r2Check = validation("r2BucketName", "cf-set-r2");

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (hasFieldErrors) return;
    setSaving(true);
    try {
      const updated = await adapter.updateSettings({
        accountId,
        ...(apiToken.trim() ? { apiToken: apiToken.trim() } : {}),
        workerName,
        r2BucketName,
        kvNamespaceTitle,
        storageMode,
        customDomain,
        siteTitle,
        language: locale,
      });
      setApiToken("");
      onConfigChanged(updated);
      pushToast(t("settings.savedToast"), "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setDiagnostics(null);
    try {
      const res = await adapter.verifyConnection();
      setDiagnostics(res);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setTesting(false);
    }
  };

  const handleDeployWorker = async () => {
    setDeploying(true);
    setDeployProgress([]);
    try {
      const res = await adapter.deployWorker(
        { workerName, rotateAuthSecret: rotateSecret },
        (event) => {
          setDeployProgress((prev) => [...prev, event]);
        },
      );
      setRotateSecret(false);
      pushToast(t("settings.deploySuccess", { url: res.workerBaseUrl }), "success", 4500);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error", 5000);
    } finally {
      setDeploying(false);
    }
  };

  const r2Tone: BadgeTone = diagnostics
    ? diagnostics.r2.ok
      ? "success"
      : diagnostics.r2.notEnabled
        ? "warning"
        : "danger"
    : "neutral";

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} />

      {/* Authentication Card */}
      <Card
        title={t("settings.authSection")}
        actions={
          config.authMode !== "none" ? (
            <Badge tone="success">
              <StatusDot color="success" />
              <span>
                {config.authMode === "oauth"
                  ? config.userEmail || t("auth.connectedOAuth")
                  : `${t("auth.connectedToken")} (${config.maskedToken ?? ""})`}
              </span>
            </Badge>
          ) : (
            <Badge tone="warning">
              <StatusDot color="warning" />
              <span>{t("auth.notConnected")}</span>
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-4">
          <Hint>{t(hosted ? "settings.oauthSectionDescHosted" : "settings.oauthSectionDesc")}</Hint>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" loading={authBusy} onClick={onStartOAuthPkce}>
              {t("auth.signInOAuth")}
            </Button>
            <Button variant="secondary" disabled={authBusy} onClick={onStartDeviceFlow}>
              {t("auth.signInDevice")}
            </Button>
            {config.authMode !== "none" && (
              <Button variant="danger" disabled={authBusy} onClick={onLogout}>
                {t("auth.signOut")}
              </Button>
            )}
          </div>

          {accounts.length > 0 && (
            <Field className="max-w-[440px]">
              <Label htmlFor="cf-account-select">{t("auth.accountLabel")}</Label>
              <Select
                id="cf-account-select"
                value={accountId}
                onChange={async (ev) => {
                  const nextId = ev.target.value;
                  setAccountId(nextId);
                  const updated = await adapter.updateSettings({ accountId: nextId });
                  onConfigChanged(updated);
                }}
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.id.slice(0, 8)}…)
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      </Card>

      {/* Resources & API Token Fallback Form */}
      <form onSubmit={handleSave} className="flex flex-col gap-4">
        <Card title={t("settings.resourcesSection")}>
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-4">
                <Field>
                  <Label htmlFor="cf-set-account">{t("settings.accountIdLabel")}</Label>
                  <Input
                    id="cf-set-account"
                    mono
                    autoComplete="off"
                    spellCheck={false}
                    value={accountId}
                    onChange={(ev) => setAccountId(ev.target.value)}
                    {...accountCheck.inputProps}
                  />
                  {accountCheck.error}
                </Field>

                <Field>
                  <Label htmlFor="cf-set-token">{t("settings.apiTokenLabel")}</Label>
                  <Input
                    id="cf-set-token"
                    type="password"
                    // A Cloudflare API token, not a site password: keep it out of password managers.
                    autoComplete="off"
                    data-1p-ignore
                    data-lpignore="true"
                    mono
                    placeholder={t("settings.apiTokenPlaceholder")}
                    value={apiToken}
                    onChange={(ev) => setApiToken(ev.target.value)}
                  />
                </Field>

                <Field>
                  <Label htmlFor="cf-set-worker">{t("field.worker.label")}</Label>
                  <Input
                    id="cf-set-worker"
                    mono
                    placeholder={t("field.worker.placeholder")}
                    value={workerName}
                    onChange={(ev) => setWorkerName(ev.target.value)}
                    {...workerCheck.inputProps}
                  />
                  {workerCheck.error}
                </Field>

                <Field>
                  <Label htmlFor="cf-set-domain">{t("settings.customDomainLabel")}</Label>
                  <Input
                    id="cf-set-domain"
                    mono
                    placeholder={t("settings.customDomainPlaceholder")}
                    value={customDomain}
                    onChange={(ev) => setCustomDomain(ev.target.value)}
                    {...domainCheck.inputProps}
                  />
                  {domainCheck.error}
                </Field>
              </div>

              <div className="flex flex-col gap-4">
                <Field>
                  <Label htmlFor="cf-set-r2">{t("settings.r2BucketLabel")}</Label>
                  <Input
                    id="cf-set-r2"
                    mono
                    value={r2BucketName}
                    onChange={(ev) => setR2BucketName(ev.target.value)}
                    {...r2Check.inputProps}
                  />
                  {r2Check.error}
                </Field>

                <Field>
                  <Label htmlFor="cf-set-kv">{t("settings.kvTitleLabel")}</Label>
                  <Input
                    id="cf-set-kv"
                    mono
                    value={kvNamespaceTitle}
                    onChange={(ev) => setKvNamespaceTitle(ev.target.value)}
                  />
                </Field>

                <Field>
                  <Label htmlFor="cf-set-storage">{t("settings.storageModeLabel")}</Label>
                  <Select
                    id="cf-set-storage"
                    value={storageMode}
                    onChange={(ev) => setStorageMode(ev.target.value as StorageMode)}
                  >
                    <option value="auto">{t("settings.storageAuto")}</option>
                    <option value="r2">{t("settings.storageR2")}</option>
                    <option value="kv">{t("settings.storageKv")}</option>
                  </Select>
                </Field>

                <Field>
                  <Label htmlFor="cf-set-site">{t("settings.siteTitleLabel")}</Label>
                  <Input
                    id="cf-set-site"
                    value={siteTitle}
                    onChange={(ev) => setSiteTitle(ev.target.value)}
                  />
                </Field>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" variant="primary" loading={saving} disabled={hasFieldErrors}>
                  {t("settings.saveButton")}
                </Button>
                <Button
                  variant="secondary"
                  loading={testing}
                  disabled={!config.hasCredentials}
                  onClick={() => void handleTestConnection()}
                >
                  {t("settings.testConnection")}
                </Button>
                <Button
                  variant="secondary"
                  loading={deploying}
                  disabled={!config.hasCredentials}
                  onClick={() => void handleDeployWorker()}
                >
                  {t("settings.deployGateway")}
                </Button>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-muted-foreground select-none">
                <input
                  type="checkbox"
                  className="size-[15px] cursor-pointer accent-primary"
                  checked={rotateSecret}
                  disabled={!config.hasCredentials || deploying}
                  onChange={(ev) => setRotateSecret(ev.target.checked)}
                />
                <span>{t("settings.rotateSecretLabel")}</span>
              </label>
            </div>

            {diagnostics && (
              <div className="mt-1 grid grid-cols-1 gap-3 md:grid-cols-3">
                <DiagnosticTile
                  title={t("settings.diagWorkers")}
                  tone={diagnostics.workers.ok ? "success" : "danger"}
                  status={diagnostics.workers.ok ? t("settings.diagOk") : t("settings.diagError")}
                >
                  {diagnostics.workers.ok
                    ? diagnostics.workers.subdomain
                      ? `${diagnostics.workers.subdomain}.workers.dev`
                      : t("settings.diagOk")
                    : diagnostics.workers.error}
                </DiagnosticTile>

                <DiagnosticTile
                  title={t("settings.diagKv")}
                  tone={diagnostics.kv.ok ? "success" : "danger"}
                  status={
                    diagnostics.kv.ok
                      ? t("settings.diagCount", { count: diagnostics.kv.count ?? 0 })
                      : t("settings.diagError")
                  }
                >
                  {diagnostics.kv.ok ? kvNamespaceTitle : diagnostics.kv.error}
                </DiagnosticTile>

                <DiagnosticTile
                  title={t("settings.diagR2")}
                  tone={r2Tone}
                  status={
                    diagnostics.r2.ok
                      ? t("settings.diagCount", { count: diagnostics.r2.count ?? 0 })
                      : diagnostics.r2.notEnabled
                        ? t("settings.diagFallback")
                        : t("settings.diagError")
                  }
                >
                  {diagnostics.r2.ok ? (
                    r2BucketName
                  ) : diagnostics.r2.notEnabled && diagnostics.r2.dashboardUrl ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void adapter.openExternalUrl(diagnostics.r2.dashboardUrl!)}
                    >
                      <ExternalLinkIcon size={13} />
                      <span>{t("settings.enableR2Link")}</span>
                    </Button>
                  ) : (
                    diagnostics.r2.error
                  )}
                </DiagnosticTile>
              </div>
            )}

            {deploying && deployProgress.length > 0 && <ProgressStepper events={deployProgress} />}
          </div>
        </Card>
      </form>

      {/* Appearance & Language */}
      <Card title={t("settings.appearanceSection")}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <Field>
            <Label id="cf-theme-label">{t("settings.themeLabel")}</Label>
            <SegmentedControl<ThemePreference>
              ariaLabelledBy="cf-theme-label"
              value={preference}
              onChange={setPreference}
              options={[
                { value: "system", label: t("settings.themeSystem") },
                { value: "light", label: t("settings.themeLight") },
                { value: "dark", label: t("settings.themeDark") },
              ]}
            />
          </Field>

          <Field>
            <Label htmlFor="cf-set-lang">{t("settings.languageLabel")}</Label>
            <Select
              id="cf-set-lang"
              value={locale}
              onChange={async (ev) => {
                const nextLang = ev.target.value as Locale;
                setLocale(nextLang);
                try {
                  const updated = await adapter.updateSettings({ language: nextLang });
                  onConfigChanged(updated);
                } catch {
                  // Local switch still succeeds
                }
              }}
            >
              {supportedLocales.map((code) => (
                <option key={code} value={code}>
                  {localeInfo[code].nativeName} ({code})
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>
    </div>
  );
}

import React, { useEffect, useState } from "react";
import type {
  CfDropAdapter,
  ConnectionDiagnostics,
  Locale,
  ProgressEvent,
  SafeAccountInfo,
  SafeConfigSnapshot,
  StorageMode,
} from "../../../../src/shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { useTheme } from "../context/ThemeContext.tsx";
import type { ThemePreference } from "../context/ThemeContext.tsx";
import { useToast } from "../context/ToastContext.tsx";
import { Badge, Button, Card, SegmentedControl, StatusDot } from "../components/Primitives.tsx";
import { ProgressStepper } from "../components/ProgressStepper.tsx";

export function SettingsView({
  adapter,
  config,
  accounts,
  authBusy,
  onStartOAuthPkce,
  onStartDeviceFlow,
  onLogout,
  onConfigChanged,
}: {
  adapter: CfDropAdapter;
  config: SafeConfigSnapshot;
  accounts: SafeAccountInfo[];
  authBusy: boolean;
  onStartOAuthPkce: () => void;
  onStartDeviceFlow: () => void;
  onLogout: () => void;
  onConfigChanged: (next: SafeConfigSnapshot) => void;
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

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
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

  const handleDeployGateway = async () => {
    setDeploying(true);
    setDeployProgress([]);
    try {
      const res = await adapter.deployWorker({ workerName }, (event) => {
        setDeployProgress((prev) => [...prev, event]);
      });
      pushToast(t("settings.deploySuccess", { url: res.workerBaseUrl }), "success", 4500);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error", 5000);
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="cf-stack">
      <div className="cf-page-header">
        <h1 className="cf-page-title">{t("settings.title")}</h1>
      </div>

      {/* Authentication Card */}
      <Card
        title={t("settings.authSection")}
        actions={
          config.authMode !== "none" ? (
            <Badge tone="success">
              <StatusDot color="success" />
              {config.authMode === "oauth"
                ? config.userEmail || t("auth.connectedOAuth")
                : `${t("auth.connectedToken")} (${config.maskedToken ?? ""})`}
            </Badge>
          ) : (
            <Badge tone="warning">
              <StatusDot color="warning" />
              {t("auth.notConnected")}
            </Badge>
          )
        }
      >
        <div className="cf-stack">
          <p className="cf-hint">{t("settings.oauthSectionDesc")}</p>
          <div className="cf-row">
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
            <div className="cf-field" style={{ maxWidth: 420 }}>
              <label className="cf-label" htmlFor="cf-account-select">
                {t("auth.accountLabel")}
              </label>
              <select
                id="cf-account-select"
                className="cf-select"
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
              </select>
            </div>
          )}
        </div>
      </Card>

      {/* Resources & API Token Fallback Form */}
      <form onSubmit={handleSave} className="cf-stack">
        <Card title={t("settings.resourcesSection")}>
          <div className="cf-upload-grid">
            <div className="cf-stack">
              <div className="cf-field">
                <label className="cf-label" htmlFor="cf-set-account">
                  {t("settings.accountIdLabel")}
                </label>
                <input
                  id="cf-set-account"
                  className="cf-input cf-input-mono"
                  value={accountId}
                  onChange={(ev) => setAccountId(ev.target.value)}
                />
              </div>

              <div className="cf-field">
                <label className="cf-label" htmlFor="cf-set-token">
                  {t("settings.apiTokenLabel")}
                </label>
                <input
                  id="cf-set-token"
                  type="password"
                  className="cf-input cf-input-mono"
                  placeholder={t("settings.apiTokenPlaceholder")}
                  value={apiToken}
                  onChange={(ev) => setApiToken(ev.target.value)}
                />
              </div>

              <div className="cf-field">
                <label className="cf-label" htmlFor="cf-set-worker">
                  {t("field.worker.label")}
                </label>
                <input
                  id="cf-set-worker"
                  className="cf-input cf-input-mono"
                  value={workerName}
                  onChange={(ev) => setWorkerName(ev.target.value)}
                />
              </div>

              <div className="cf-field">
                <label className="cf-label" htmlFor="cf-set-domain">
                  {t("settings.customDomainLabel")}
                </label>
                <input
                  id="cf-set-domain"
                  className="cf-input cf-input-mono"
                  placeholder={t("settings.customDomainPlaceholder")}
                  value={customDomain}
                  onChange={(ev) => setCustomDomain(ev.target.value)}
                />
              </div>
            </div>

            <div className="cf-stack">
              <div className="cf-field">
                <label className="cf-label" htmlFor="cf-set-r2">
                  {t("settings.r2BucketLabel")}
                </label>
                <input
                  id="cf-set-r2"
                  className="cf-input cf-input-mono"
                  value={r2BucketName}
                  onChange={(ev) => setR2BucketName(ev.target.value)}
                />
              </div>

              <div className="cf-field">
                <label className="cf-label" htmlFor="cf-set-kv">
                  {t("settings.kvTitleLabel")}
                </label>
                <input
                  id="cf-set-kv"
                  className="cf-input cf-input-mono"
                  value={kvNamespaceTitle}
                  onChange={(ev) => setKvNamespaceTitle(ev.target.value)}
                />
              </div>

              <div className="cf-field">
                <label className="cf-label" htmlFor="cf-set-storage">
                  {t("settings.storageModeLabel")}
                </label>
                <select
                  id="cf-set-storage"
                  className="cf-select"
                  value={storageMode}
                  onChange={(ev) => setStorageMode(ev.target.value as StorageMode)}
                >
                  <option value="auto">{t("settings.storageAuto")}</option>
                  <option value="r2">{t("settings.storageR2")}</option>
                  <option value="kv">{t("settings.storageKv")}</option>
                </select>
              </div>

              <div className="cf-field">
                <label className="cf-label" htmlFor="cf-set-site">
                  {t("settings.siteTitleLabel")}
                </label>
                <input
                  id="cf-set-site"
                  className="cf-input"
                  value={siteTitle}
                  onChange={(ev) => setSiteTitle(ev.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="cf-row" style={{ marginTop: 18 }}>
            <Button type="submit" variant="primary" loading={saving}>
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
              onClick={() => void handleDeployGateway()}
            >
              {t("settings.deployGateway")}
            </Button>
          </div>

          {diagnostics && (
            <div className="cf-row" style={{ marginTop: 14 }}>
              <Badge tone={diagnostics.workers.ok ? "success" : "danger"}>
                {t("settings.diagWorkers")}:{" "}
                {diagnostics.workers.ok
                  ? diagnostics.workers.subdomain
                    ? `${diagnostics.workers.subdomain}.workers.dev`
                    : t("settings.diagOk")
                  : t("settings.diagError")}
              </Badge>
              <Badge tone={diagnostics.kv.ok ? "success" : "danger"}>
                {t("settings.diagKv")}:{" "}
                {diagnostics.kv.ok
                  ? t("settings.diagCount", { count: diagnostics.kv.count ?? 0 })
                  : t("settings.diagError")}
              </Badge>
              <Badge
                tone={
                  diagnostics.r2.ok ? "success" : diagnostics.r2.notEnabled ? "warning" : "danger"
                }
              >
                {t("settings.diagR2")}:{" "}
                {diagnostics.r2.ok
                  ? t("settings.diagCount", { count: diagnostics.r2.count ?? 0 })
                  : diagnostics.r2.notEnabled
                    ? t("settings.diagFallback")
                    : t("settings.diagError")}
              </Badge>
            </div>
          )}

          {deploying && deployProgress.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <ProgressStepper events={deployProgress} />
            </div>
          )}
        </Card>
      </form>

      {/* Appearance & Language */}
      <Card title={t("settings.appearanceSection")}>
        <div className="cf-row-between">
          <div className="cf-field">
            <span className="cf-label">{t("settings.themeLabel")}</span>
            <SegmentedControl<ThemePreference>
              value={preference}
              onChange={setPreference}
              options={[
                { value: "system", label: t("settings.themeSystem") },
                { value: "light", label: t("settings.themeLight") },
                { value: "dark", label: t("settings.themeDark") },
              ]}
            />
          </div>

          <div className="cf-field" style={{ minWidth: 220 }}>
            <label className="cf-label" htmlFor="cf-set-lang">
              {t("settings.languageLabel")}
            </label>
            <select
              id="cf-set-lang"
              className="cf-select"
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
            </select>
          </div>
        </div>
      </Card>
    </div>
  );
}

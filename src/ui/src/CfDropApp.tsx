import React, { useCallback, useEffect, useState } from "react";
import type {
  CfDropAdapter,
  DeviceFlowStartResult,
  Locale,
  RuntimeInfo,
  SafeAccountInfo,
  SafeConfigSnapshot,
  StagedUploadFile,
  UploadHistoryEntry,
  WorkerDiscoveryResult,
} from "../../../src/shared/index.ts";
import { I18nProvider, useI18n } from "./context/I18nContext.tsx";
import { ThemeProvider } from "./context/ThemeContext.tsx";
import { ToastProvider, useToast } from "./context/ToastContext.tsx";
import { DeviceLoginModal } from "./components/DeviceLoginModal.tsx";
import { browserFilesToStaged } from "./components/Dropzone.tsx";
import {
  CfDropLogo,
  CloudUploadIcon,
  GlobeIcon,
  HistoryIcon,
  SettingsIcon,
} from "./components/Icons.tsx";
import { Button, StatusDot } from "./components/Primitives.tsx";
import { HistoryView } from "./views/HistoryView.tsx";
import { SettingsView } from "./views/SettingsView.tsx";
import { UploadView } from "./views/UploadView.tsx";

type ActiveTab = "upload" | "history" | "settings";

function CfDropShell({
  adapter,
  config,
  setConfig,
}: {
  adapter: CfDropAdapter;
  config: SafeConfigSnapshot;
  setConfig: React.Dispatch<React.SetStateAction<SafeConfigSnapshot | null>>;
}) {
  const { t, locale, setLocale, supportedLocales, localeInfo } = useI18n();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<ActiveTab>("upload");
  const [runtimeInfo, setRuntimeInfo] = useState<RuntimeInfo | null>(null);
  const [accounts, setAccounts] = useState<SafeAccountInfo[]>([]);
  const [workerDiscovery, setWorkerDiscovery] = useState<WorkerDiscoveryResult>({
    workers: [{ name: config.workerName, isConfiguredDefault: true }],
    customDomain: config.customDomain,
  });
  const [loadingWorkers, setLoadingWorkers] = useState(false);
  const [stagedFiles, setStagedFiles] = useState<StagedUploadFile[]>([]);
  const [openWithNoticeCount, setOpenWithNoticeCount] = useState(0);
  const [history, setHistory] = useState<UploadHistoryEntry[]>([]);

  const [authBusy, setAuthBusy] = useState(false);
  const [deviceSession, setDeviceSession] = useState<DeviceFlowStartResult | null>(null);
  const [windowDragging, setWindowDragging] = useState(false);

  const refreshWorkers = useCallback(async () => {
    setLoadingWorkers(true);
    try {
      const res = await adapter.listWorkers();
      setWorkerDiscovery(res);
    } finally {
      setLoadingWorkers(false);
    }
  }, [adapter]);

  const refreshHistory = useCallback(async () => {
    try {
      const items = await adapter.getUploadHistory();
      setHistory(items);
    } catch {
      // Ignore history read errors
    }
  }, [adapter]);

  const refreshAccounts = useCallback(async () => {
    try {
      const list = await adapter.listAccounts();
      setAccounts(list);
    } catch {
      setAccounts([]);
    }
  }, [adapter]);

  // Initial load of runtime info, workers, history, accounts
  useEffect(() => {
    void adapter.getRuntimeInfo().then(setRuntimeInfo);
    void refreshHistory();
  }, [adapter, refreshHistory]);

  useEffect(() => {
    void refreshWorkers();
    if (config.hasCredentials) {
      void refreshAccounts();
    }
  }, [config.hasCredentials, config.accountId, refreshWorkers, refreshAccounts]);

  // Desktop GUI OS "Right-click > Open With" handoff (cold start + warm second-instance)
  useEffect(() => {
    const injectExternalFiles = (incoming: StagedUploadFile[]) => {
      if (incoming.length === 0) return;
      setStagedFiles((prev) => {
        const existingPaths = new Set(prev.map((f) => f.localPath).filter(Boolean));
        const deduped = incoming.filter((f) => !f.localPath || !existingPaths.has(f.localPath));
        return [...deduped, ...prev];
      });
      setOpenWithNoticeCount((prev) => prev + incoming.length);
      setTab("upload");
    };

    if (adapter.consumePendingOpenedFiles) {
      void adapter.consumePendingOpenedFiles().then(injectExternalFiles);
    }

    if (adapter.onExternalFilesOpened) {
      return adapter.onExternalFilesOpened(injectExternalFiles);
    }
    return undefined;
  }, [adapter]);

  // Global keyboard shortcuts (Cmd/Ctrl+1/2/3 tabs, Cmd/Ctrl+O file picker) & clipboard file/image paste
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!(ev.metaKey || ev.ctrlKey)) return;
      if (ev.key === "1") {
        ev.preventDefault();
        setTab("upload");
      } else if (ev.key === "2") {
        ev.preventDefault();
        setTab("history");
      } else if (ev.key === "3") {
        ev.preventDefault();
        setTab("settings");
      } else if (ev.key.toLowerCase() === "o") {
        ev.preventDefault();
        setTab("upload");
        window.dispatchEvent(new CustomEvent("cfdrop:pick-files"));
      }
    };

    const onPaste = (ev: ClipboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const files: File[] = [];
      if (ev.clipboardData?.files && ev.clipboardData.files.length > 0) {
        files.push(...Array.from(ev.clipboardData.files));
      } else if (ev.clipboardData?.items) {
        for (const item of Array.from(ev.clipboardData.items)) {
          if (item.kind === "file") {
            const f = item.getAsFile();
            if (f) files.push(f);
          }
        }
      }
      if (files.length === 0) return;
      ev.preventDefault();
      const staged = browserFilesToStaged(files);
      setStagedFiles((prev) => [...prev, ...staged]);
      setTab("upload");
      pushToast(t("upload.pasteAdded", { count: staged.length }), "success");
    };

    let dragDepth = 0;
    const hasFiles = (ev: DragEvent) =>
      Boolean(ev.dataTransfer?.types && Array.from(ev.dataTransfer.types).includes("Files"));

    const onDragEnter = (ev: DragEvent) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      dragDepth++;
      setWindowDragging(true);
    };
    const onDragOver = (ev: DragEvent) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
    };
    const onDragLeave = (ev: DragEvent) => {
      if (!hasFiles(ev)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setWindowDragging(false);
    };
    const onDrop = (ev: DragEvent) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      dragDepth = 0;
      setWindowDragging(false);
      // If drop occurred outside the Dropzone card itself, stage files and switch to Upload tab
      const target = ev.target as HTMLElement | null;
      if (target?.closest(".cfdropzone")) return;
      if (ev.dataTransfer?.files && ev.dataTransfer.files.length > 0) {
        const staged = browserFilesToStaged(ev.dataTransfer.files);
        setStagedFiles((prev) => [...prev, ...staged]);
        setTab("upload");
      }
    };
    const onNativeDrag = (ev: Event) => {
      const active = Boolean((ev as CustomEvent<boolean>).detail);
      setWindowDragging(active);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("cfdrop-native-drag", onNativeDrag);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("cfdrop-native-drag", onNativeDrag);
    };
  }, [pushToast, t]);

  // Poll Device Authorization Grant while modal is open
  useEffect(() => {
    if (!deviceSession) return;
    let active = true;
    const intervalMs = Math.max(1500, deviceSession.interval * 1000);
    const timer = window.setInterval(async () => {
      if (!active) return;
      try {
        const status = await adapter.pollDeviceFlow(deviceSession.sessionId);
        if (!active) return;
        if (status.status === "completed") {
          setDeviceSession(null);
          if (status.config) setConfig(status.config);
          if (status.accounts) setAccounts(status.accounts);
          pushToast(t("auth.signedInToast"), "success");
        } else if (status.status === "error") {
          setDeviceSession(null);
          pushToast(status.error || t("common.error"), "error", 5000);
        } else if (status.status === "cancelled") {
          setDeviceSession(null);
        }
      } catch (err) {
        if (!active) return;
        setDeviceSession(null);
        pushToast(err instanceof Error ? err.message : String(err), "error");
      }
    }, intervalMs);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [adapter, deviceSession, pushToast, setConfig, t]);

  const handleStartOAuthPkce = async () => {
    setAuthBusy(true);
    pushToast(t("auth.signingIn"), "info", 4000);
    try {
      const res = await adapter.loginWithBrowserPkce();
      setConfig(res.config);
      setAccounts(res.accounts);
      pushToast(t("auth.signedInToast"), "success");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error", 5000);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleStartDeviceFlow = async () => {
    setAuthBusy(true);
    try {
      const session = await adapter.startDeviceFlow();
      setDeviceSession(session);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error", 5000);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    setAuthBusy(true);
    try {
      const updated = await adapter.logout();
      setConfig(updated);
      setAccounts([]);
      pushToast(t("auth.signedOutToast"), "info");
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleQuickLocaleChange = async (nextLocale: Locale) => {
    setLocale(nextLocale);
    try {
      const updated = await adapter.updateSettings({ language: nextLocale });
      setConfig(updated);
    } catch {
      // Keep local selection even if config save fails
    }
  };

  return (
    <div
      className="cf-shell"
      data-platform={runtimeInfo?.platform}
      data-os={runtimeInfo?.os}
    >
      <header className="cf-topbar">
        <div className="cf-topbar-left">
          <div className="cf-brand">
            <span className="cf-brand-mark">
              <CfDropLogo size={28} />
            </span>
            <span>{t("app.name")}</span>
          </div>
        </div>

        <nav className="cf-topbar-center cf-nav" aria-label={t("nav.ariaLabel")}>
          <button
            type="button"
            className="cf-nav-item"
            data-active={tab === "upload"}
            onClick={() => setTab("upload")}
          >
            <CloudUploadIcon size={15} />
            {t("nav.upload")}
          </button>
          <button
            type="button"
            className="cf-nav-item"
            data-active={tab === "history"}
            onClick={() => setTab("history")}
          >
            <HistoryIcon size={15} />
            {t("nav.history")}
          </button>
          <button
            type="button"
            className="cf-nav-item"
            data-active={tab === "settings"}
            onClick={() => setTab("settings")}
          >
            <SettingsIcon size={15} />
            {t("nav.settings")}
          </button>
        </nav>

        <div className="cf-topbar-right">
          <label className="cf-topbar-lang">
            <GlobeIcon size={14} />
            <select
              aria-label={t("settings.languageLabel")}
              className="cf-select cf-select-compact"
              value={locale}
              onChange={(ev) => void handleQuickLocaleChange(ev.target.value as Locale)}
            >
              {supportedLocales.map((code) => (
                <option key={code} value={code}>
                  {localeInfo[code].nativeName}
                </option>
              ))}
            </select>
          </label>

          {/* Auth Status Pill */}
          {config.hasCredentials ? (
            <Button variant="secondary" size="sm" onClick={() => setTab("settings")}>
              <StatusDot color="success" />
              {config.userEmail ||
                (config.authMode === "oauth"
                  ? t("auth.connectedOAuth")
                  : t("auth.connectedToken"))}
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              loading={authBusy}
              onClick={() => void handleStartOAuthPkce()}
            >
              {t("auth.signInOAuth")}
            </Button>
          )}
        </div>
      </header>

      <div className="cf-scroll-area">
        <main className="cf-main">
        {tab === "upload" && (
          <UploadView
            adapter={adapter}
            config={config}
            workerDiscovery={workerDiscovery}
            loadingWorkers={loadingWorkers}
            onRefreshWorkers={() => void refreshWorkers()}
            stagedFiles={stagedFiles}
            onAddFiles={(incoming) => setStagedFiles((prev) => [...prev, ...incoming])}
            onRemoveFile={(id) =>
              setStagedFiles((prev) => prev.filter((item) => item.id !== id))
            }
            onClearFiles={() => setStagedFiles([])}
            openWithNoticeCount={openWithNoticeCount}
            onDismissOpenWithNotice={() => setOpenWithNoticeCount(0)}
            onUploadCompleted={() => {
              void refreshHistory();
              void refreshWorkers();
            }}
            onStartOAuthPkce={() => void handleStartOAuthPkce()}
            onStartDeviceFlow={() => void handleStartDeviceFlow()}
            authBusy={authBusy}
          />
        )}

        {tab === "history" && (
          <HistoryView
            adapter={adapter}
            config={config}
            history={history}
            onHistoryUpdated={refreshHistory}
          />
        )}

        {tab === "settings" && (
          <SettingsView
            adapter={adapter}
            config={config}
            accounts={accounts}
            authBusy={authBusy}
            onStartOAuthPkce={() => void handleStartOAuthPkce()}
            onStartDeviceFlow={() => void handleStartDeviceFlow()}
            onLogout={() => void handleLogout()}
            onConfigChanged={(updated) => setConfig(updated)}
          />
        )}
        </main>
      </div>

      <DeviceLoginModal
        session={deviceSession}
        onOpenVerification={(url) => void adapter.openExternalUrl(url)}
        onCopyCode={async (code) => {
          await adapter.copyText(code);
          pushToast(t("common.copied"), "success");
        }}
        onCancel={() => {
          if (deviceSession) {
            void adapter.cancelDeviceFlow(deviceSession.sessionId);
          }
          setDeviceSession(null);
        }}
      />

      {windowDragging && (
        <div className="cfdrop-overlay" aria-hidden="true">
          <div className="cfdrop-overlay-box">
            <span className="cfdropzone-icon" style={{ margin: 0 }}>
              <CloudUploadIcon size={24} />
            </span>
            <span>{t("upload.dropOverlay")}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function CfDropRoot({
  adapter,
  config,
  setConfig,
  bootError,
}: {
  adapter: CfDropAdapter;
  config: SafeConfigSnapshot | null;
  setConfig: React.Dispatch<React.SetStateAction<SafeConfigSnapshot | null>>;
  bootError: string | null;
}) {
  const { t } = useI18n();

  if (bootError) {
    return (
      <div className="cf-boot-error">
        <div className="cf-banner cf-banner-danger">{bootError}</div>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="cf-center-screen">
        <div className="cf-row">
          <span className="cf-spinner" />
          <span>{t("common.loading")}</span>
        </div>
      </div>
    );
  }

  return <CfDropShell adapter={adapter} config={config} setConfig={setConfig} />;
}

export function CfDropApp({ adapter }: { adapter: CfDropAdapter }) {
  const [config, setConfig] = useState<SafeConfigSnapshot | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    adapter
      .getConfig()
      .then(setConfig)
      .catch((err) => setBootError(err instanceof Error ? err.message : String(err)));
  }, [adapter]);

  return (
    <ThemeProvider>
      <I18nProvider initialLocale={config?.language}>
        <ToastProvider>
          <CfDropRoot
            adapter={adapter}
            config={config}
            setConfig={setConfig}
            bootError={bootError}
          />
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}

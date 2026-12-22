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
} from "../../shared/index.ts";
import { AppFooter } from "./components/AppFooter.tsx";
import { DeviceLoginModal } from "./components/DeviceLoginModal.tsx";
import { CloudUploadIcon } from "./components/Icons.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { Banner, Spinner } from "./components/ui/index.ts";
import { I18nProvider, useI18n } from "./context/I18nContext.tsx";
import { ThemeProvider } from "./context/ThemeContext.tsx";
import { ToastProvider, useToast } from "./context/ToastContext.tsx";
import { useWindowFileHandlers } from "./hooks/useWindowFileHandlers.ts";
import { useTabRoute } from "./hooks/useTabRoute.ts";
import { HistoryView } from "./views/HistoryView.tsx";
import { SettingsView } from "./views/SettingsView.tsx";
import { UploadView } from "./views/UploadView.tsx";

/** Optional extras for the start page (the Upload tab), used by the web app. */
interface HomeOptions {
  /** Browser title of the start page, instead of "Upload \u2014 CF Drop". */
  homeTitle?: (locale: Locale) => string;
  /** Shown under the upload form to signed-out visitors of the hosted web app. */
  about?: (locale: Locale) => React.ReactNode;
}

function CfDropShell({
  adapter,
  config,
  setConfig,
  homeTitle,
  about,
}: HomeOptions & {
  adapter: CfDropAdapter;
  config: SafeConfigSnapshot;
  setConfig: React.Dispatch<React.SetStateAction<SafeConfigSnapshot | null>>;
}) {
  const { t, locale, setLocale } = useI18n();
  const { pushToast } = useToast();

  const [tab, setTab] = useTabRoute();
  const pageTitle =
    tab === "upload" && homeTitle ? homeTitle(locale) : `${t(`nav.${tab}`)} \u2014 CF Drop`;
  useEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);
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
    } catch {
      // Signed out or offline: keep the configured default worker in the list.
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
    // Signed out, the Cloudflare API calls can only fail; the form keeps the configured worker.
    if (!config.hasCredentials) return;
    void refreshWorkers();
    void refreshAccounts();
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

  const handleAddFiles = useCallback((incoming: StagedUploadFile[]) => {
    setStagedFiles((prev) => [...prev, ...incoming]);
  }, []);

  const handlePastedFiles = useCallback(
    (count: number) => {
      pushToast(t("upload.pasteAdded", { count }), "success");
    },
    [pushToast, t],
  );

  useWindowFileHandlers({
    onSelectTab: setTab,
    onAddFiles: handleAddFiles,
    onPastedFiles: handlePastedFiles,
    onDraggingChange: setWindowDragging,
  });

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
          pushToast(status.error || t("auth.deviceFailed"), "error", 5000);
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
      // Phones (and short landscape windows) scroll the whole page, so browser bars can
      // collapse; larger windows keep the header fixed and scroll only the content.
      className="flex min-h-dvh w-full flex-col bg-background shell:h-dvh shell:overflow-hidden shell:overscroll-none"
      data-platform={runtimeInfo?.platform}
      data-os={runtimeInfo?.os}
    >
      {/* Lets keyboard users jump past the header straight to the page content. */}
      <a
        href="#main-content"
        onClick={(ev) => {
          // Move focus without touching the hash, which holds the current tab.
          ev.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
        className="sr-only z-50 rounded-lg bg-surface px-3 py-2 text-sm font-semibold text-foreground shadow-md focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:outline-2 focus:outline-primary"
      >
        {t("nav.skipToContent")}
      </a>

      <TopBar
        tab={tab}
        onSelectTab={setTab}
        config={config}
        historyCount={history.length}
        authBusy={authBusy}
        onStartOAuthPkce={() => void handleStartOAuthPkce()}
        onChangeLocale={(next) => void handleQuickLocaleChange(next)}
        insetForWindowControls={runtimeInfo?.platform === "desktop" && runtimeInfo?.os === "darwin"}
      />

      <div className="flex-1 overflow-x-clip shell:min-h-0 shell:overflow-y-auto shell:overscroll-none">
        {/* Bottom padding on phones clears the tab bar. */}
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1080px] px-4 pt-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] outline-none sm:px-5 md:px-8 md:pt-10 md:pb-14"
        >
          {tab === "upload" && (
            <UploadView
              adapter={adapter}
              config={config}
              workerDiscovery={workerDiscovery}
              loadingWorkers={loadingWorkers}
              onRefreshWorkers={() => void refreshWorkers()}
              stagedFiles={stagedFiles}
              onAddFiles={handleAddFiles}
              onRemoveFile={(id) => setStagedFiles((prev) => prev.filter((item) => item.id !== id))}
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

          {tab === "upload" && runtimeInfo?.hosted && !config.hasCredentials && about?.(locale)}

          {tab === "history" && (
            <HistoryView
              adapter={adapter}
              config={config}
              history={history}
              onHistoryUpdated={refreshHistory}
              onNavigateUpload={() => setTab("upload")}
              onNavigateSettings={() => setTab("settings")}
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
              hosted={Boolean(runtimeInfo?.hosted)}
            />
          )}

          <AppFooter adapter={adapter} version={runtimeInfo?.version} />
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
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-90 grid place-items-center bg-overlay p-6"
        >
          <div className="flex w-full max-w-[460px] flex-col items-center gap-3.5 rounded-[18px] border-2 border-dashed border-primary bg-surface px-7 py-11 text-center text-[17px] font-bold shadow-xl">
            <span className="grid size-[52px] place-items-center rounded-full border border-brand-border bg-surface text-brand">
              <CloudUploadIcon size={26} />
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
  ...home
}: HomeOptions & {
  adapter: CfDropAdapter;
  config: SafeConfigSnapshot | null;
  setConfig: React.Dispatch<React.SetStateAction<SafeConfigSnapshot | null>>;
  bootError: string | null;
}) {
  const { t } = useI18n();

  if (bootError) {
    return (
      <div className="mx-auto my-16 max-w-[520px] p-8">
        <Banner tone="danger" role="alert">
          {bootError}
        </Banner>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="grid min-h-dvh place-items-center text-muted-foreground">
        <div className="flex items-center gap-2">
          <Spinner />
          <span>{t("common.loading")}</span>
        </div>
      </div>
    );
  }

  return <CfDropShell adapter={adapter} config={config} setConfig={setConfig} {...home} />;
}

export function CfDropApp({ adapter, ...home }: HomeOptions & { adapter: CfDropAdapter }) {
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
            {...home}
          />
        </ToastProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}

/**
 * The small "Share with CF Drop" window: lists the files being uploaded from a right-click,
 * shows their links when done, and offers to open the main app.
 * State comes from the main process (`src/native/host/quick-share.ts`) over `window.cfdrop`.
 */

import { useEffect, useState } from "react";
import {
  Button,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  FileVisual,
  I18nProvider,
  Spinner,
  ThemeProvider,
  cn,
  useI18n,
} from "@cfdrop/ui";
import type { Locale } from "../../../shared/i18n.ts";
import { detectMimeType, formatFileSize } from "../../../shared/index.ts";
import type { DesktopBridge, ShareJob } from "../../electron/ipc-contract.ts";

/** Reads `window.cfdrop` on use rather than at import, so the page can be previewed with a stub. */
const bridge: Pick<DesktopBridge, "invoke" | "onShareJobs"> = {
  invoke: (method, ...args) => window.cfdrop.invoke(method, ...args),
  onShareJobs: (listener) => window.cfdrop.onShareJobs(listener),
};

function useShareJobs(): ShareJob[] {
  const [jobs, setJobs] = useState<ShareJob[]>([]);
  useEffect(() => {
    const unsubscribe = bridge.onShareJobs(setJobs);
    void bridge.invoke("getShareJobs").then(setJobs);
    return unsubscribe;
  }, []);
  return jobs;
}

function StatusIcon({ status }: { status: ShareJob["status"] }) {
  if (status === "uploading") return <Spinner />;
  if (status === "done") {
    return (
      <span className="grid size-5 place-items-center rounded-full bg-success text-white">
        <CheckIcon size={12} />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="grid size-5 place-items-center rounded-full bg-danger text-white">
        <CloseIcon size={11} />
      </span>
    );
  }
  return <span className="size-5 rounded-full border-2 border-border-strong" />;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant={copied ? "secondary" : "ghost"}
      onClick={async () => {
        await bridge.invoke("copyText", text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
    >
      {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
      {copied ? t("upload.copiedShort") : label}
    </Button>
  );
}

function JobRow({ job }: { job: ShareJob }) {
  const { t } = useI18n();
  const detail =
    job.status === "done" && job.publicUrl
      ? job.publicUrl
      : job.status === "failed"
        ? job.errorCode === "notSignedIn"
          ? t("share.notSignedIn")
          : (job.error ?? t("share.statusFailed"))
        : job.status === "uploading"
          ? t("share.statusUploading")
          : `${formatFileSize(job.size)} · ${t("share.statusQueued")}`;

  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <FileVisual fileName={job.fileName} contentType={detectMimeType(job.fileName)} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{job.fileName}</p>
        <p
          className={cn(
            "truncate text-xs",
            job.status === "done" ? "font-mono text-brand" : "text-muted-foreground",
            job.status === "failed" && "text-danger",
          )}
          title={detail}
        >
          {detail}
        </p>
      </div>
      {job.status === "done" && job.publicUrl ? (
        <CopyButton text={job.publicUrl} label={t("share.copyLink")} />
      ) : (
        <StatusIcon status={job.status} />
      )}
    </li>
  );
}

function ShareContent() {
  const { t } = useI18n();
  const jobs = useShareJobs();

  const active = jobs.filter((job) => job.status === "queued" || job.status === "uploading");
  const done = jobs.filter((job) => job.status === "done");
  const failed = jobs.filter((job) => job.status === "failed");
  const needsSignIn = failed.some((job) => job.errorCode === "notSignedIn");

  useEffect(() => {
    document.title = t("share.windowTitle");
  }, [t]);

  const summary =
    active.length > 0
      ? t("share.summaryUploading", { count: active.length })
      : failed.length > 0
        ? t("share.summaryFailed", { count: failed.length })
        : done.length > 1
          ? t("share.summaryDoneMulti", { count: done.length })
          : done.length === 1
            ? t("share.summaryDone")
            : t("common.loading");

  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        {active.length > 0 ? <Spinner /> : null}
        <p className="text-sm font-semibold" role="status" aria-live="polite">
          {summary}
        </p>
      </header>

      <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
        {jobs.map((job) => (
          <JobRow key={job.id} job={job} />
        ))}
      </ul>

      <footer className="flex items-center gap-2 border-t border-border bg-muted px-4 py-3">
        <Button
          size="sm"
          variant={needsSignIn ? "primary" : "secondary"}
          onClick={() => void bridge.invoke("showMainWindow")}
        >
          {t("share.openApp")}
        </Button>
        <div className="flex-1" />
        {done.length > 1 ? (
          <CopyButton text={done.map((job) => job.publicUrl).join("\n")} label={t("share.copyAll")} />
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => window.close()}>
          {t("common.close")}
        </Button>
      </footer>
    </div>
  );
}

export function ShareWindow() {
  const [locale, setLocale] = useState<Locale | undefined>();

  useEffect(() => {
    void bridge
      .invoke("getConfig")
      .then((config) => setLocale(config.language))
      .catch(() => undefined);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") window.close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <ThemeProvider>
      <I18nProvider initialLocale={locale}>
        <ShareContent />
      </I18nProvider>
    </ThemeProvider>
  );
}

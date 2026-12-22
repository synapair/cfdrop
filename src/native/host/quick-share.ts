/**
 * "Share with CF Drop": uploads files handed over from the OS right away, with the user's
 * default settings, then copies the links and shows a notification.
 *
 * Files often arrive one process launch at a time (Windows Explorer and Linux file managers start
 * the app once per selected file), so requests are collected for a short moment and handled as one
 * batch. All side effects go through `QuickShareHost`, which keeps this class free of Electron
 * and easy to test.
 */

import type { StagedUploadFile } from "../../shared/adapter.ts";

/** One file in the "Share with CF Drop" window. */
export interface ShareJob {
  id: string;
  fileName: string;
  size: number;
  status: "queued" | "uploading" | "done" | "failed";
  publicUrl?: string;
  /** Raw error message from the upload. */
  error?: string;
  /** Known failure the UI translates (takes precedence over `error`). */
  errorCode?: "notSignedIn";
}

export interface QuickShareHost {
  stageFiles(paths: readonly string[], cwd?: string): Promise<StagedUploadFile[]>;
  isSignedIn(): Promise<boolean>;
  upload(file: StagedUploadFile): Promise<{ publicUrl: string }>;
  /** Shows (or focuses) the share window. */
  showWindow(): void;
  /** Sends the current job list to the share window. */
  publish(jobs: readonly ShareJob[]): void;
  copyToClipboard(text: string): void;
  /** The controller stays busy until this is done, so the app does not quit before it. */
  notify(result: { succeeded: ShareJob[]; failed: ShareJob[] }): void | Promise<void>;
  /** Called when every queued file has been handled. */
  onIdle(): void;
}

export interface QuickShareOptions {
  /** How long to wait for more files before starting (ms). */
  batchDelayMs?: number;
}

export class QuickShareController {
  private readonly host: QuickShareHost;
  private readonly batchDelayMs: number;
  private jobs: ShareJob[] = [];
  private readonly files = new Map<string, StagedUploadFile>();
  private pending: Array<{ paths: string[]; cwd?: string }> = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  /** Batches being read from disk or uploaded. */
  private flushing = 0;
  /** Index of the first job not yet included in a clipboard copy / notification. */
  private reportedUpTo = 0;

  constructor(host: QuickShareHost, options: QuickShareOptions = {}) {
    this.host = host;
    this.batchDelayMs = options.batchDelayMs ?? 400;
  }

  enqueue(paths: readonly string[], cwd?: string): void {
    if (paths.length === 0) return;
    this.pending.push({ paths: [...paths], cwd });
    this.host.showWindow();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => void this.flush(), this.batchDelayMs);
  }

  getJobs(): ShareJob[] {
    return [...this.jobs];
  }

  /** True while files are waiting or uploading. */
  isBusy(): boolean {
    return this.flushing > 0 || this.pending.length > 0 || this.flushTimer !== null;
  }

  private async flush(): Promise<void> {
    this.flushing += 1;
    this.flushTimer = null;
    const requests = this.pending;
    this.pending = [];

    try {
      for (const { paths, cwd } of requests) {
        for (const file of await this.host.stageFiles(paths, cwd)) {
          this.files.set(file.id, file);
          this.jobs.push({ id: file.id, fileName: file.fileName, size: file.size, status: "queued" });
        }
      }
      this.host.publish(this.jobs);
      await this.run();
    } finally {
      this.flushing -= 1;
    }
    // Files may have arrived while uploading; they are picked up by their own flush.
    if (!this.isBusy()) this.host.onIdle();
  }

  private update(id: string, patch: Partial<ShareJob>): void {
    this.jobs = this.jobs.map((job) => (job.id === id ? { ...job, ...patch } : job));
    this.host.publish(this.jobs);
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      // More files may arrive while the results are being reported.
      while (this.jobs.some((job) => job.status === "queued")) {
        await this.uploadQueued();
        await this.report();
      }
    } finally {
      this.running = false;
    }
  }

  private async uploadQueued(): Promise<void> {
    const signedIn = await this.host.isSignedIn();
    let next = this.jobs.find((job) => job.status === "queued");
    while (next) {
      if (!signedIn) {
        this.update(next.id, { status: "failed", errorCode: "notSignedIn" });
      } else {
        this.update(next.id, { status: "uploading" });
        try {
          const file = this.files.get(next.id);
          if (!file) throw new Error(`Missing file for ${next.fileName}`);
          const { publicUrl } = await this.host.upload(file);
          this.update(next.id, { status: "done", publicUrl });
        } catch (err) {
          this.update(next.id, {
            status: "failed",
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      next = this.jobs.find((job) => job.status === "queued");
    }
  }

  private async report(): Promise<void> {
    const batch = this.jobs.slice(this.reportedUpTo);
    this.reportedUpTo = this.jobs.length;
    if (batch.length === 0) return;

    const succeeded = batch.filter((job) => job.status === "done");
    const failed = batch.filter((job) => job.status === "failed");
    if (succeeded.length > 0) {
      this.host.copyToClipboard(succeeded.map((job) => job.publicUrl).join("\n"));
    }
    await this.host.notify({ succeeded, failed });
  }
}

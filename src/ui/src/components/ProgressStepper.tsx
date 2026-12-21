import React from "react";
import type { AppMessageKey, ProgressEvent } from "../../../shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { cn } from "../lib/cn.ts";
import { CheckIcon } from "./Icons.tsx";
import { Spinner } from "./ui/index.ts";

const STEP_KEYS: Record<ProgressEvent["step"], AppMessageKey> = {
  "resolve-resources": "progress.resolve-resources",
  "provision-kv": "progress.provision-kv",
  "provision-r2": "progress.provision-r2",
  "generate-worker": "progress.generate-worker",
  "deploy-worker": "progress.deploy-worker",
  "enable-subdomain": "progress.enable-subdomain",
  "upload-r2": "progress.upload-r2",
  "write-metadata": "progress.write-metadata",
  complete: "progress.complete",
};

export function ProgressStepper({ events }: { events: ProgressEvent[] }) {
  const { t } = useI18n();
  if (events.length === 0) return null;

  // Deduplicate keeping the latest message per step while preserving order
  const uniqueSteps: ProgressEvent[] = [];
  for (const ev of events) {
    const idx = uniqueSteps.findIndex((s) => s.step === ev.step);
    if (idx >= 0) {
      uniqueSteps[idx] = ev;
    } else {
      uniqueSteps.push(ev);
    }
  }

  return (
    <div
      aria-live="polite"
      className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted px-4 py-4"
    >
      {uniqueSteps.map((ev, index) => {
        const isLast = index === uniqueSteps.length - 1;
        const isDone = ev.step === "complete" || !isLast;
        return (
          <div
            key={`${ev.step}-${index}`}
            data-state={isDone ? "done" : "active"}
            className={cn(
              "flex items-center gap-2.5 text-[13px]",
              isDone ? "text-success" : "font-semibold text-foreground",
            )}
          >
            {isDone ? <CheckIcon size={14} /> : <Spinner />}
            <span>{t(STEP_KEYS[ev.step])}</span>
          </div>
        );
      })}
    </div>
  );
}

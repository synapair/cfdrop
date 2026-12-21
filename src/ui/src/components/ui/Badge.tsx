import React from "react";
import { cn } from "../../lib/cn.ts";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

const TONES: Record<BadgeTone, string> = {
  neutral: "border-border text-muted-foreground",
  accent: "border-brand-border bg-brand-soft text-brand",
  info: "border-brand-border bg-brand-soft text-brand",
  success: "border-success-border bg-success-soft text-success",
  warning: "border-warning-border bg-warning-soft text-warning",
  danger: "border-danger-border bg-danger-soft text-danger",
};

export function Badge({
  tone = "neutral",
  mono = false,
  className,
  children,
}: {
  tone?: BadgeTone;
  /** Use the monospace font (for hosts, slugs, MIME types, sizes). */
  mono?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs leading-normal font-semibold whitespace-nowrap",
        mono && "font-mono text-[11px]",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

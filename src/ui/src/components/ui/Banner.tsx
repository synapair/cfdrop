import React from "react";
import { cn } from "../../lib/cn.ts";

export type BannerTone = "neutral" | "accent" | "success" | "warning" | "danger";

const TONES: Record<BannerTone, string> = {
  neutral: "border-border bg-muted",
  accent: "border-brand-border bg-brand-soft",
  success: "border-success-border bg-success-soft",
  warning: "border-warning-border bg-warning-soft",
  danger: "border-danger-border bg-danger-soft",
};

/** Inline callout. Put text on the start side and optional actions on the end side. */
export function Banner({
  tone = "neutral",
  compact = false,
  role,
  className,
  children,
}: {
  tone?: BannerTone;
  compact?: boolean;
  role?: React.AriaRole;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role={role}
      className={cn(
        "flex flex-wrap items-center justify-between gap-3.5 rounded-xl border",
        compact ? "px-3 py-2 text-xs" : "px-4 py-3.5 text-[13.5px]",
        TONES[tone],
        className,
      )}
    >
      {children}
    </div>
  );
}

export function BannerText({
  title,
  description,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
}) {
  return (
    <div>
      <div className="font-semibold text-foreground">{title}</div>
      {description && (
        <div className="mt-0.5 text-[12.5px] text-muted-foreground">{description}</div>
      )}
    </div>
  );
}

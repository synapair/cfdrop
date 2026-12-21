import React from "react";
import { cn } from "../../lib/cn.ts";

export function Card({
  title,
  actions,
  compact = false,
  className,
  children,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  compact?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-border bg-surface",
        compact ? "p-4 sm:p-5" : "p-4 sm:p-6",
        className,
      )}
    >
      {(title || actions) && (
        <header className="mb-4 flex items-start justify-between gap-3 sm:mb-5 sm:items-center">
          {title ? (
            <h2 className="flex min-w-0 items-center gap-2 text-base font-bold tracking-tight sm:text-[17px]">
              {title}
            </h2>
          ) : (
            <span />
          )}
          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </header>
      )}
      {children}
    </section>
  );
}

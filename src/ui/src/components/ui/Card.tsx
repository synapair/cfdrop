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
        compact ? "p-5" : "p-6",
        className,
      )}
    >
      {(title || actions) && (
        <header className="mb-5 flex items-center justify-between gap-3">
          {title ? (
            <h2 className="flex items-center gap-2 text-[17px] font-bold tracking-tight">
              {title}
            </h2>
          ) : (
            <span />
          )}
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </header>
      )}
      {children}
    </section>
  );
}

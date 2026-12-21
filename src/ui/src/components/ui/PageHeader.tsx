import React from "react";

/** Page title, subtitle, and optional controls on the end side. */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[clamp(24px,3.2vw,30px)] leading-tight font-extrabold tracking-[-0.03em] text-balance">
          {title}
        </h1>
        {subtitle && <p className="max-w-[40em] text-[15px] text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

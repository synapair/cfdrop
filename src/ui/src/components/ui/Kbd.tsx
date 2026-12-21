import React from "react";
import { cn } from "../../lib/cn.ts";

/**
 * Keyboard shortcut hint. Use `subtle` on light surfaces; the default style is meant
 * to sit inside a primary (filled) button.
 */
export function Kbd({ subtle = false, children }: { subtle?: boolean; children: React.ReactNode }) {
  return (
    <kbd
      className={cn(
        // Hidden on touch-only devices, where there is no keyboard to press.
        "inline-flex h-[19px] min-w-5 items-center justify-center rounded-[5px] border px-1.5 font-sans text-[11px] leading-none font-semibold [@media(hover:none)_and_(pointer:coarse)]:hidden",
        subtle
          ? "border-border bg-muted text-faint-foreground"
          : "border-white/25 bg-white/15 text-inherit group-disabled/button:border-border group-disabled/button:bg-surface",
      )}
    >
      {children}
    </kbd>
  );
}

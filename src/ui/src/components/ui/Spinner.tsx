import React from "react";
import { cn } from "../../lib/cn.ts";

/** Small inline spinner that inherits the current text color. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-[15px] shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent",
        className,
      )}
    />
  );
}

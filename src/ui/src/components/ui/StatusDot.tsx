import React from "react";
import { cn } from "../../lib/cn.ts";

const COLORS = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  muted: "bg-faint-foreground",
} as const;

export function StatusDot({ color }: { color: keyof typeof COLORS }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-[7px] shrink-0 rounded-full", COLORS[color])}
    />
  );
}

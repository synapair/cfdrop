import React from "react";
import { Hint } from "./Field.tsx";
import { Spinner } from "./Spinner.tsx";

export function EmptyState({
  icon,
  message,
  action,
}: {
  icon: React.ReactNode;
  message: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-5 py-10 text-center">
      <div className="grid size-[52px] place-items-center rounded-full border border-border bg-muted text-faint-foreground">
        {icon}
      </div>
      <Hint>{message}</Hint>
      {action}
    </div>
  );
}

/** Centered spinner with a label, for loading placeholders. */
export function LoadingState({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-6 text-muted-foreground">
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

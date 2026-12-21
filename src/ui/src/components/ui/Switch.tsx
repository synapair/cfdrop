import React from "react";
import { Hint, Label } from "./Field.tsx";

/** A labelled on/off switch inside a bordered row. */
export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  badge,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: React.ReactNode;
  description?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
}) {
  const labelId = React.useId();
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border px-3.5 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span id={labelId}>
            <Label>{label}</Label>
          </span>
          {badge}
        </div>
        {description && <Hint>{description}</Hint>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={
          "group relative h-[23px] w-10 shrink-0 rounded-full border border-input bg-surface transition-colors " +
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " +
          "disabled:cursor-not-allowed disabled:opacity-50 aria-checked:border-primary aria-checked:bg-primary"
        }
      >
        <span
          className={
            "absolute start-0.5 top-0.5 size-[17px] rounded-full bg-white shadow-sm transition-transform " +
            "group-aria-checked:translate-x-[17px] rtl:group-aria-checked:-translate-x-[17px]"
          }
        />
      </button>
    </div>
  );
}

import React from "react";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

/** A small group of mutually exclusive options (radio group styled as a pill bar). */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex flex-wrap gap-0.5 rounded-[10px] border border-border bg-muted p-[3px]"
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          disabled={disabled}
          onClick={() => onChange(opt.value)}
          className={
            "rounded-md border border-transparent px-2.5 py-1 text-[12.5px] font-medium text-muted-foreground transition-colors " +
            "hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary " +
            "disabled:cursor-not-allowed disabled:opacity-45 " +
            "aria-checked:border-input aria-checked:bg-surface aria-checked:font-semibold aria-checked:text-foreground"
          }
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

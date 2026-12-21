import React, { useRef } from "react";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

/**
 * A small group of mutually exclusive options (radio group styled as a pill bar).
 * Follows the ARIA radio group pattern: one Tab stop (the selected option), and the arrow
 * keys, Home, and End move and select within the group. Name the group with `ariaLabel` or
 * `ariaLabelledBy` (the id of the visible field label).
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  ariaLabelledBy,
  disabled = false,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  disabled?: boolean;
}) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value),
  );

  const moveTo = (index: number) => {
    const count = options.length;
    const next = ((index % count) + count) % count;
    onChange(options[next]!.value);
    buttons.current[next]?.focus();
  };

  const handleKeyDown = (ev: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    // In right-to-left layouts the visual direction of the arrow keys flips.
    const rtl = getComputedStyle(ev.currentTarget).direction === "rtl";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const backward = rtl ? "ArrowRight" : "ArrowLeft";
    if (ev.key === forward || ev.key === "ArrowDown") moveTo(index + 1);
    else if (ev.key === backward || ev.key === "ArrowUp") moveTo(index - 1);
    else if (ev.key === "Home") moveTo(0);
    else if (ev.key === "End") moveTo(options.length - 1);
    else return;
    ev.preventDefault();
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className="inline-flex flex-wrap gap-0.5 rounded-[10px] border border-border bg-muted p-[3px]"
    >
      {options.map((opt, index) => (
        <button
          key={opt.value}
          ref={(el) => {
            buttons.current[index] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          tabIndex={index === selectedIndex ? 0 : -1}
          disabled={disabled}
          onClick={() => onChange(opt.value)}
          onKeyDown={(ev) => handleKeyDown(ev, index)}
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

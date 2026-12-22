import React from "react";
import { cn } from "../../lib/cn.ts";
import { ChevronDownIcon } from "../Icons.tsx";

/** Vertical stack of a label, a control, and optional hint or error text. */
export function Field({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("flex flex-col gap-1.5", className)}>{children}</div>;
}

/** Row that puts a label on the start side and a control (e.g. a button) on the end side. */
export function FieldLabelRow({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-2">{children}</div>;
}

/** Renders a <label> when `htmlFor` is given, otherwise a plain <span>. */
export function Label({
  htmlFor,
  id,
  className,
  children,
}: {
  htmlFor?: string;
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const classes = cn(
    "inline-flex items-center gap-1.5 text-[13px] font-semibold text-foreground",
    className,
  );
  return htmlFor ? (
    <label htmlFor={htmlFor} id={id} className={classes}>
      {children}
    </label>
  ) : (
    <span id={id} className={classes}>
      {children}
    </span>
  );
}

export function Hint({
  id,
  className,
  children,
}: {
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <p id={id} className={cn("m-0 text-xs/normal text-faint-foreground", className)}>
      {children}
    </p>
  );
}

export function ErrorText({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} className="m-0 text-xs font-medium text-danger">
      {children}
    </p>
  );
}

/** Small uppercase heading that starts a group of form fields. */
export function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 text-[11.5px] font-bold tracking-[0.12em] text-faint-foreground uppercase">
      {children}
    </p>
  );
}

/**
 * A titled group of fields. Place several inside a `divide-y` container to get
 * hairline separators between groups.
 */
export function FormSection({
  title,
  children,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0">
      <SectionTitle>{title}</SectionTitle>
      {children}
    </div>
  );
}

const CONTROL =
  "h-10 w-full min-w-0 rounded-[10px] border border-input bg-surface px-3 text-sm text-foreground " +
  "transition-[border-color,box-shadow] placeholder:text-faint-foreground " +
  "hover:border-border-strong focus:border-brand focus:ring-3 focus:ring-brand-soft focus:outline-none " +
  "disabled:cursor-not-allowed disabled:opacity-60 " +
  "aria-invalid:border-danger aria-invalid:focus:border-danger aria-invalid:focus:ring-danger-soft";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Use the monospace font (for identifiers, slugs, tokens). */
  mono?: boolean;
}

export function Input({ mono = false, className, ...rest }: InputProps) {
  return (
    <input
      className={cn(CONTROL, mono && "font-mono text-[13px]", "read-only:bg-muted", className)}
      {...rest}
    />
  );
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  mono?: boolean;
}

export function Select({ mono = false, className, children, ...rest }: SelectProps) {
  return (
    <div className="relative w-full min-w-0">
      <select
        className={cn(
          CONTROL,
          "cursor-pointer appearance-none truncate pe-9",
          mono && "font-mono text-[13px]",
          className,
        )}
        {...rest}
      >
        {children}
      </select>
      <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-faint-foreground">
        <ChevronDownIcon />
      </span>
    </div>
  );
}

/** Input with buttons beside it (e.g. "Regenerate", "Show"). */
export function InputGroup({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-2 [&>*:first-child]:flex-1">{children}</div>;
}

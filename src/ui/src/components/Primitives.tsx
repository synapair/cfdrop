import React, { useEffect } from "react";
import { useI18n } from "../context/I18nContext.tsx";
import { CloseIcon } from "./Icons.tsx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  const sizeClass =
    size === "sm"
      ? "cf-btn-sm"
      : size === "lg"
        ? "cf-btn-lg"
        : size === "icon"
          ? "cf-btn-sm cf-btn-icon"
          : "";
  return (
    <button
      type={type}
      className={`cf-btn cf-btn-${variant} ${sizeClass} ${className}`.trim()}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <span className="cf-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

export function Badge({
  tone = "neutral",
  mono = false,
  className = "",
  children,
}: {
  tone?: BadgeTone;
  mono?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const toneClass = tone === "neutral" ? "" : `cf-badge-${tone}`;
  const monoClass = mono ? "cf-badge-mono" : "";
  return <span className={`cf-badge ${toneClass} ${monoClass} ${className}`.trim()}>{children}</span>;
}

export function Kbd({
  subtle = false,
  children,
}: {
  subtle?: boolean;
  children: React.ReactNode;
}) {
  return <kbd className={`cf-kbd ${subtle ? "cf-kbd-subtle" : ""}`.trim()}>{children}</kbd>;
}

export function StatusDot({ color }: { color: "success" | "warning" | "danger" | "muted" }) {
  const map = {
    success: "var(--cf-success)",
    warning: "var(--cf-warning)",
    danger: "var(--cf-danger)",
    muted: "var(--cf-text-muted)",
  };
  return <span className="cf-status-dot" style={{ background: map[color] }} aria-hidden="true" />;
}

export function Card({
  title,
  actions,
  compact = false,
  className = "",
  children,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  compact?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`cf-card ${compact ? "cf-card-compact" : ""} ${className}`.trim()}>
      {(title || actions) && (
        <header className="cf-card-header">
          {title ? <h2 className="cf-card-title">{title}</h2> : <span />}
          {actions ? <div className="cf-row">{actions}</div> : null}
        </header>
      )}
      {children}
    </section>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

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
    <div className="cf-segmented" role="radiogroup" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          data-active={value === opt.value}
          disabled={disabled}
          className="cf-segmented-btn"
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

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
  return (
    <div className="cf-toggle-row">
      <div className="cf-toggle-text">
        <div className="cf-row">
          <span className="cf-label">{label}</span>
          {badge}
        </div>
        {description && <p className="cf-hint">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        className="cf-switch"
        onClick={() => onChange(!checked)}
      >
        <span className="cf-switch-thumb" />
      </button>
    </div>
  );
}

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
    <div className="cf-empty-box">
      <div className="cf-empty-icon">{icon}</div>
      <p className="cf-hint">{message}</p>
      {action}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="cf-modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="cf-modal cf-stack">
        <div className="cf-row-between">
          <h3 className="cf-card-title">{title}</h3>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("common.close")}>
            <CloseIcon size={15} />
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

import React, { useEffect, useId, useRef } from "react";
import { useI18n } from "../../context/I18nContext.tsx";
import { CloseIcon } from "../Icons.tsx";
import { Button } from "./Button.tsx";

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
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Dialog focus management: move focus in on open, keep Tab inside, close on Escape, lock the
  // page behind, and return focus to the control that opened the dialog when it closes.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () =>
      Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
    // Prefer the first control in the body over the close button in the header.
    const initial = focusables().find((el) => !el.closest("[data-modal-header]"));
    (initial ?? focusables()[0] ?? panelRef.current)?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onCloseRef.current();
        return;
      }
      if (ev.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        ev.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (ev.shiftKey && (active === first || !panelRef.current?.contains(active))) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && (active === last || !panelRef.current?.contains(active))) {
        ev.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-60 grid place-items-center overflow-y-auto overscroll-contain bg-overlay p-4 sm:p-5"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="flex w-full max-w-[520px] flex-col gap-4 rounded-[18px] border border-border bg-surface p-5 shadow-xl outline-none sm:p-7"
      >
        <div data-modal-header className="flex items-center justify-between gap-3">
          <h3 id={titleId} className="text-[17px] font-bold tracking-tight">
            {title}
          </h3>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("common.close")}>
            <CloseIcon size={15} />
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Right-aligned (end-aligned in RTL) row of modal buttons. */
export function ModalActions({ children }: { children: React.ReactNode }) {
  return <div className="flex justify-end gap-2">{children}</div>;
}

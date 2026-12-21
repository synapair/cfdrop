import React, { useEffect, useId } from "react";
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
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-60 grid place-items-center bg-overlay p-5"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="flex w-full max-w-[520px] flex-col gap-4 rounded-[18px] border border-border bg-surface p-7 shadow-xl">
        <div className="flex items-center justify-between gap-3">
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

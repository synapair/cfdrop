import React, { createContext, useCallback, useContext, useState } from "react";
import { CloseIcon } from "../components/Icons.tsx";
import { Button } from "../components/ui/index.ts";
import { cn } from "../lib/cn.ts";
import { useI18n } from "./I18nContext.tsx";

export type ToastVariant = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  pushToast: (message: string, variant?: ToastVariant, durationMs?: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const VARIANT_BORDER: Record<ToastVariant, string> = {
  info: "border-input",
  success: "border-success-border",
  warning: "border-warning-border",
  error: "border-danger-border",
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, variant: ToastVariant = "info", durationMs: number = 3600) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
      window.setTimeout(() => dismiss(id), durationMs);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-80 flex flex-col gap-2 sm:inset-x-auto sm:end-5 sm:max-w-[380px] md:bottom-5"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            data-variant={toast.variant}
            className={cn(
              "pointer-events-auto flex items-center justify-between gap-3 rounded-xl border bg-surface py-2.5 ps-3.5 pe-2 text-[13px] text-foreground shadow-lg",
              VARIANT_BORDER[toast.variant],
            )}
          >
            <span>{toast.message}</span>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => dismiss(toast.id)}
              aria-label={t("common.close")}
            >
              <CloseIcon size={13} />
            </Button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

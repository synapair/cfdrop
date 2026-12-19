import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "../context/I18nContext.tsx";
import { CheckIcon, CopyIcon } from "./Icons.tsx";
import { Button } from "./Primitives.tsx";
import type { ButtonSize, ButtonVariant } from "./Primitives.tsx";

export function CopyButton({
  text,
  label,
  copiedLabel,
  onCopy,
  variant = "primary",
  size = "sm",
  iconOnly = false,
}: {
  text: string;
  label: string;
  copiedLabel?: string;
  onCopy: (text: string) => Promise<void>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleClick = async () => {
    await onCopy(text);
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 1800);
  };

  return (
    <Button
      variant={variant}
      size={iconOnly ? "icon" : size}
      data-copied={copied}
      onClick={() => void handleClick()}
      aria-label={label}
      title={label}
    >
      {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
      {!iconOnly && <span>{copied ? (copiedLabel ?? t("upload.copiedShort")) : label}</span>}
    </Button>
  );
}

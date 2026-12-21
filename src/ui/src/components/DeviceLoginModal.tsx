import React from "react";
import type { DeviceFlowStartResult } from "../../../shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { CopyButton } from "./CopyButton.tsx";
import { ExternalLinkIcon } from "./Icons.tsx";
import { Button, Modal, ModalActions, Spinner } from "./ui/index.ts";

export function DeviceLoginModal({
  session,
  onOpenVerification,
  onCopyCode,
  onCancel,
}: {
  session: DeviceFlowStartResult | null;
  onOpenVerification: (url: string) => void;
  onCopyCode: (code: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  if (!session) return null;

  const targetUrl = session.verificationUriComplete || session.verificationUri;

  return (
    <Modal open={true} title={t("auth.deviceTitle")} onClose={onCancel}>
      <p className="text-[15px] text-muted-foreground">{t("auth.deviceDesc")}</p>
      <div className="rounded-xl border border-border bg-muted p-4 text-center font-mono text-[28px] font-bold tracking-[0.16em]">
        {session.userCode}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CopyButton
          text={session.userCode}
          label={t("auth.deviceCopyCode")}
          onCopy={onCopyCode}
          variant="secondary"
          size="md"
        />
        <Button variant="primary" onClick={() => onOpenVerification(targetUrl)}>
          <ExternalLinkIcon size={14} />
          <span>{t("auth.deviceOpenLink")}</span>
        </Button>
      </div>
      <div className="flex items-center gap-2 text-muted-foreground">
        <Spinner />
        <span>{t("auth.deviceWaiting")}</span>
      </div>
      <ModalActions>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </ModalActions>
    </Modal>
  );
}

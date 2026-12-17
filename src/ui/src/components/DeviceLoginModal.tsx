import React from "react";
import type { DeviceFlowStartResult } from "../../../../src/shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { CopyIcon, ExternalLinkIcon } from "./Icons.tsx";
import { Button, Modal } from "./Primitives.tsx";

export function DeviceLoginModal({
  session,
  onOpenVerification,
  onCopyCode,
  onCancel,
}: {
  session: DeviceFlowStartResult | null;
  onOpenVerification: (url: string) => void;
  onCopyCode: (code: string) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  if (!session) return null;

  const targetUrl = session.verificationUriComplete || session.verificationUri;

  return (
    <Modal open={true} title={t("auth.deviceTitle")} onClose={onCancel}>
      <p className="cf-page-subtitle" style={{ margin: 0 }}>
        {t("auth.deviceDesc")}
      </p>
      <div className="cf-device-code">{session.userCode}</div>
      <div className="cf-row-between">
        <Button variant="secondary" onClick={() => onCopyCode(session.userCode)}>
          <CopyIcon size={14} />
          {t("auth.deviceCopyCode")}
        </Button>
        <Button variant="primary" onClick={() => onOpenVerification(targetUrl)}>
          <ExternalLinkIcon size={14} />
          {t("auth.deviceOpenLink")}
        </Button>
      </div>
      <div className="cf-row" style={{ color: "var(--cf-text-secondary)", fontSize: 13 }}>
        <span className="cf-spinner" aria-hidden="true" />
        <span>{t("auth.deviceWaiting")}</span>
      </div>
      <div className="cf-modal-actions">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </Modal>
  );
}

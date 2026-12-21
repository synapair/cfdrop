import React from "react";
import { detectFileCategory, formatFileSize } from "../../../shared/index.ts";
import type { AppUploadResponse } from "../../../shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { CopyButton } from "./CopyButton.tsx";
import { FileVisual } from "./FileVisual.tsx";
import { CheckIcon, ExternalLinkIcon, LockIcon } from "./Icons.tsx";
import { Badge, Banner, Button, Card } from "./ui/index.ts";

function buildMarkdownSnippet(fileName: string, contentType: string, url: string): string {
  const safeName = fileName.replace(/[[\]]/g, "");
  const isImage = detectFileCategory(contentType, fileName) === "image";
  return isImage ? `![${safeName}](${url})` : `[${safeName}](${url})`;
}

export function UploadResultCard({
  results,
  onCopy,
  onOpenExternal,
  onReset,
}: {
  results: AppUploadResponse[];
  onCopy: (text: string) => Promise<void>;
  onOpenExternal: (url: string) => void;
  onReset: () => void;
}) {
  const { t } = useI18n();
  if (results.length === 0) return null;

  return (
    <Card
      title={
        <>
          <span className="inline-flex text-success">
            <CheckIcon size={18} />
          </span>
          <span>{t("upload.successTitle")}</span>
        </>
      }
      actions={
        <Button variant="ghost" size="sm" onClick={onReset}>
          {t("upload.uploadAnother")}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {results.map((res) => {
          const markdown = buildMarkdownSnippet(
            res.metadata.fileName,
            res.metadata.contentType,
            res.publicUrl,
          );
          return (
            <div
              key={res.metadata.slug}
              className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5 font-semibold">
                  <FileVisual
                    fileName={res.metadata.fileName}
                    contentType={res.metadata.contentType}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-semibold">
                      {res.metadata.fileName}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-normal text-muted-foreground">
                      <span>{formatFileSize(res.metadata.size)}</span>
                      <span>·</span>
                      <Badge mono>{res.storageBackend.toUpperCase()}</Badge>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {res.metadata.passwordHash && (
                    <Badge tone="warning">
                      <LockIcon size={11} />
                      <span>{t("history.protectedBadge")}</span>
                    </Badge>
                  )}
                  {res.metadata.trackingEnabled && (
                    <Badge tone="success">{t("history.trackedBadge")}</Badge>
                  )}
                </div>
              </div>

              <div className="truncate rounded-full border border-border bg-muted px-3.5 py-2 font-mono text-xs text-muted-foreground">
                {res.publicUrl}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <CopyButton
                  text={res.publicUrl}
                  label={t("upload.copyUrl")}
                  onCopy={onCopy}
                  variant="primary"
                />
                <CopyButton
                  text={markdown}
                  label={t("upload.copyMarkdown")}
                  onCopy={onCopy}
                  variant="secondary"
                />
                <Button variant="secondary" size="sm" onClick={() => onOpenExternal(res.publicUrl)}>
                  <ExternalLinkIcon size={14} />
                  <span>{t("upload.openUrl")}</span>
                </Button>
              </div>

              {res.r2FallbackUsed && (
                <Banner tone="warning" compact>
                  <span>{t("upload.fallbackNotice")}</span>
                </Banner>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

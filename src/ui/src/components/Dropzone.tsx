import React, { useCallback, useEffect, useRef, useState } from "react";
import { detectMimeType, formatFileSize } from "../../../shared/index.ts";
import type { StagedUploadFile } from "../../../shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { FileVisual } from "./FileVisual.tsx";
import { CloudUploadIcon, TrashIcon } from "./Icons.tsx";
import { shortcutLabel } from "../lib/platform.ts";
import { Badge, Button, Kbd, Label, buttonClasses } from "./ui/index.ts";

export function browserFilesToStaged(fileList: FileList | File[]): StagedUploadFile[] {
  const arr = Array.from(fileList);
  return arr.map((file, idx) => {
    const maybePath = (file as File & { path?: string }).path;
    const rawName = file.name?.trim();
    const ext = file.type.startsWith("image/")
      ? file.type.split("/")[1]?.replace("jpeg", "jpg") || "png"
      : "bin";
    const fileName =
      rawName ||
      `clipboard-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}${
        idx > 0 ? `-${idx}` : ""
      }.${ext}`;
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${fileName}`,
      fileName,
      size: file.size,
      contentType: file.type || detectMimeType(fileName),
      ...(maybePath ? { localPath: maybePath } : {}),
      browserFile: file,
    };
  });
}

export function Dropzone({
  files,
  onAddFiles,
  onRemoveFile,
  onClear,
  onPickNativeFiles,
  disabled = false,
}: {
  files: StagedUploadFile[];
  onAddFiles: (incoming: StagedUploadFile[]) => void;
  onRemoveFile: (id: string) => void;
  onClear: () => void;
  onPickNativeFiles?: () => Promise<StagedUploadFile[]>;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleBrowseClick = useCallback(async () => {
    if (disabled) return;
    if (onPickNativeFiles) {
      const picked = await onPickNativeFiles();
      if (picked.length > 0) onAddFiles(picked);
      return;
    }
    inputRef.current?.click();
  }, [disabled, onAddFiles, onPickNativeFiles]);

  useEffect(() => {
    const onShortcutPick = () => {
      void handleBrowseClick();
    };
    window.addEventListener("cfdrop:pick-files", onShortcutPick);
    return () => window.removeEventListener("cfdrop:pick-files", onShortcutPick);
  }, [handleBrowseClick]);

  const handleDrop = (ev: React.DragEvent<HTMLDivElement>) => {
    ev.preventDefault();
    setDragging(false);
    if (disabled) return;
    if (ev.dataTransfer.files && ev.dataTransfer.files.length > 0) {
      onAddFiles(browserFilesToStaged(ev.dataTransfer.files));
    }
  };

  const totalSize = files.reduce((sum, f) => sum + f.size, 0);

  return (
    <div className="flex flex-col gap-4">
      <div
        data-dragging={dragging}
        className={
          "group/drop relative rounded-2xl border-[1.5px] border-dashed border-border-strong bg-muted px-4 pt-8 pb-7 text-center transition-colors sm:px-6 sm:pt-11 sm:pb-9 " +
          "hover:border-brand hover:bg-brand-soft data-[dragging=true]:border-brand data-[dragging=true]:bg-brand-soft " +
          "focus-visible:border-brand focus-visible:ring-3 focus-visible:ring-brand-soft focus-visible:outline-none"
        }
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={() => void handleBrowseClick()}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            void handleBrowseClick();
          }
        }}
        onDragOver={(ev) => {
          ev.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          disabled={disabled}
          onChange={(ev) => {
            if (ev.target.files && ev.target.files.length > 0) {
              onAddFiles(browserFilesToStaged(ev.target.files));
            }
            ev.target.value = "";
          }}
        />
        <div className="mx-auto mb-4 grid size-[52px] place-items-center rounded-full border border-border bg-surface text-brand transition-colors group-hover/drop:border-brand-border group-data-[dragging=true]/drop:border-brand-border">
          <CloudUploadIcon size={26} />
        </div>
        <div className="text-[17px] font-bold tracking-tight">{t("upload.dropTitle")}</div>
        <p className="mx-auto mt-1.5 max-w-[420px] text-[13.5px] text-muted-foreground">
          {t("upload.dropHint")}
        </p>
        <div
          className="mt-5 inline-flex flex-wrap items-center justify-center gap-2"
          aria-hidden="true"
        >
          <span className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <span>{t("upload.pickFiles")}</span>
            <Kbd subtle>{shortcutLabel("O")}</Kbd>
          </span>
        </div>
      </div>

      {files.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Label>{t("upload.stagedCount", { count: files.length })}</Label>
              <Badge mono>{formatFileSize(totalSize)}</Badge>
            </div>
            <Button variant="ghost" size="sm" onClick={onClear} disabled={disabled}>
              {t("upload.clearQueue")}
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            {files.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3 py-2.5 transition-colors hover:border-input"
              >
                <FileVisual
                  fileName={item.fileName}
                  contentType={item.contentType}
                  browserFile={item.browserFile}
                />
                <div className="min-w-0 flex-1">
                  <div
                    className="truncate text-[13.5px] font-semibold"
                    title={item.localPath || item.fileName}
                  >
                    {item.fileName}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <span>{formatFileSize(item.size)}</span>
                    <span>·</span>
                    <Badge mono>{item.contentType.split(";")[0]}</Badge>
                    {item.openedFromOs && <Badge tone="accent">{t("openWith.badge")}</Badge>}
                    {item.size === 0 && <Badge tone="warning">{t("upload.emptyFile")}</Badge>}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={disabled}
                  onClick={() => onRemoveFile(item.id)}
                  aria-label={`${t("upload.removeFile")}: ${item.fileName}`}
                  title={t("upload.removeFile")}
                >
                  <TrashIcon size={14} />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useRef, useState } from "react";
import { detectMimeType, formatFileSize } from "../../../../src/shared/index.ts";
import type { StagedUploadFile } from "../../../../src/shared/index.ts";
import { useI18n } from "../context/I18nContext.tsx";
import { CloudUploadIcon, FileIcon, TrashIcon } from "./Icons.tsx";
import { Badge, Button } from "./Primitives.tsx";

export function browserFilesToStaged(fileList: FileList | File[]): StagedUploadFile[] {
  const arr = Array.from(fileList);
  return arr.map((file, idx) => {
    const maybePath = (file as File & { path?: string }).path;
    const rawName = file.name?.trim();
    const ext = file.type.startsWith("image/") ? file.type.split("/")[1]?.replace("jpeg", "jpg") || "png" : "bin";
    const fileName = rawName || `clipboard-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}${idx > 0 ? `-${idx}` : ""}.${ext}`;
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

  const handleBrowseClick = async () => {
    if (disabled) return;
    if (onPickNativeFiles) {
      const picked = await onPickNativeFiles();
      if (picked.length > 0) onAddFiles(picked);
      return;
    }
    inputRef.current?.click();
  };

  React.useEffect(() => {
    const onShortcutPick = () => {
      void handleBrowseClick();
    };
    window.addEventListener("cfdrop:pick-files", onShortcutPick);
    return () => window.removeEventListener("cfdrop:pick-files", onShortcutPick);
  });

  const handleDrop = (ev: React.DragEvent<HTMLDivElement>) => {
    ev.preventDefault();
    setDragging(false);
    if (disabled) return;
    if (ev.dataTransfer.files && ev.dataTransfer.files.length > 0) {
      onAddFiles(browserFilesToStaged(ev.dataTransfer.files));
    }
  };

  return (
    <div className="cf-stack">
      <div
        className="cfdropzone"
        data-dragging={dragging}
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={handleBrowseClick}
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
        <div className="cfdropzone-icon">
          <CloudUploadIcon size={24} />
        </div>
        <div style={{ fontWeight: 600, fontSize: 15 }}>{t("upload.dropTitle")}</div>
        <p className="cf-hint" style={{ marginTop: 6 }}>
          {t("upload.dropHint")}
        </p>
        <div style={{ marginTop: 14 }}>
          <span className="cf-btn cf-btn-secondary cf-btn-sm" aria-hidden="true">
            {t("upload.pickFiles")}
          </span>
        </div>
      </div>

      {files.length > 0 && (
        <div>
          <div className="cf-row-between" style={{ marginBottom: 8 }}>
            <span className="cf-label">{t("upload.stagedCount", { count: files.length })}</span>
            <Button variant="ghost" size="sm" onClick={onClear} disabled={disabled}>
              {t("upload.clearQueue")}
            </Button>
          </div>
          <div className="cf-file-list">
            {files.map((item) => (
              <div key={item.id} className="cf-file-item">
                <span style={{ color: "var(--cf-accent)", display: "flex" }}>
                  <FileIcon size={18} />
                </span>
                <div className="cf-file-meta">
                  <div className="cf-file-name" title={item.localPath || item.fileName}>
                    {item.fileName}
                  </div>
                  <div className="cf-file-sub">
                    <span>{formatFileSize(item.size)}</span>
                    <span>·</span>
                    <span style={{ fontFamily: "var(--cf-font-mono)", fontSize: 11.5 }}>
                      {item.contentType}
                    </span>
                    {item.openedFromOs && <Badge tone="accent">{t("openWith.badge")}</Badge>}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onRemoveFile(item.id)}
                  aria-label={t("upload.removeFile")}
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

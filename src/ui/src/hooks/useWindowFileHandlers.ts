import { useEffect } from "react";
import type { StagedUploadFile } from "../../../shared/index.ts";
import { browserFilesToStaged } from "../components/Dropzone.tsx";

export type ActiveTab = "upload" | "history" | "settings";

interface WindowFileHandlerOptions {
  onSelectTab: (tab: ActiveTab) => void;
  onAddFiles: (files: StagedUploadFile[]) => void;
  onPastedFiles: (count: number) => void;
  onDraggingChange: (active: boolean) => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable;
}

function hasDraggedFiles(ev: DragEvent): boolean {
  return Boolean(ev.dataTransfer?.types && Array.from(ev.dataTransfer.types).includes("Files"));
}

/**
 * Registers global window shortcuts (Cmd/Ctrl+1/2/3 tabs, Cmd/Ctrl+O picker),
 * clipboard file/image paste, and full-window file drag-and-drop.
 */
export function useWindowFileHandlers({
  onSelectTab,
  onAddFiles,
  onPastedFiles,
  onDraggingChange,
}: WindowFileHandlerOptions): void {
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!(ev.metaKey || ev.ctrlKey)) return;
      if (ev.key === "1") {
        ev.preventDefault();
        onSelectTab("upload");
      } else if (ev.key === "2") {
        ev.preventDefault();
        onSelectTab("history");
      } else if (ev.key === "3") {
        ev.preventDefault();
        onSelectTab("settings");
      } else if (ev.key.toLowerCase() === "o") {
        ev.preventDefault();
        onSelectTab("upload");
        window.dispatchEvent(new CustomEvent("cfdrop:pick-files"));
      }
    };

    const onPaste = (ev: ClipboardEvent) => {
      if (isEditableTarget(ev.target)) return;
      const files: File[] = [];
      if (ev.clipboardData?.files && ev.clipboardData.files.length > 0) {
        files.push(...Array.from(ev.clipboardData.files));
      } else if (ev.clipboardData?.items) {
        for (const item of Array.from(ev.clipboardData.items)) {
          if (item.kind === "file") {
            const f = item.getAsFile();
            if (f) files.push(f);
          }
        }
      }
      if (files.length === 0) return;
      ev.preventDefault();
      const staged = browserFilesToStaged(files);
      onAddFiles(staged);
      onSelectTab("upload");
      onPastedFiles(staged.length);
    };

    let dragDepth = 0;

    const onDragEnter = (ev: DragEvent) => {
      if (!hasDraggedFiles(ev)) return;
      ev.preventDefault();
      dragDepth++;
      onDraggingChange(true);
    };

    const onDragOver = (ev: DragEvent) => {
      if (!hasDraggedFiles(ev)) return;
      ev.preventDefault();
    };

    const onDragLeave = (ev: DragEvent) => {
      if (!hasDraggedFiles(ev)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) onDraggingChange(false);
    };

    const onDrop = (ev: DragEvent) => {
      if (!hasDraggedFiles(ev)) return;
      ev.preventDefault();
      dragDepth = 0;
      onDraggingChange(false);
      // If drop occurred outside the Dropzone card itself, stage files and switch to Upload tab
      const target = ev.target as HTMLElement | null;
      if (target?.closest(".cfdropzone")) return;
      if (ev.dataTransfer?.files && ev.dataTransfer.files.length > 0) {
        onAddFiles(browserFilesToStaged(ev.dataTransfer.files));
        onSelectTab("upload");
      }
    };

    const onNativeDrag = (ev: Event) => {
      onDraggingChange(Boolean((ev as CustomEvent<boolean>).detail));
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("cfdrop-native-drag", onNativeDrag);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("cfdrop-native-drag", onNativeDrag);
    };
  }, [onSelectTab, onAddFiles, onPastedFiles, onDraggingChange]);
}

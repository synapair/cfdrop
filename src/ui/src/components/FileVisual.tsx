import React, { useEffect, useState } from "react";
import { cn } from "../lib/cn.ts";
import { detectFileCategory } from "../../../shared/index.ts";
import type { FileCategory } from "../../../shared/index.ts";
import {
  ArchiveIcon,
  AudioIcon,
  CodeIcon,
  FileIcon,
  FileTextIcon,
  ImageIcon,
  VideoIcon,
} from "./Icons.tsx";

const MAX_THUMBNAIL_BYTES = 20 * 1024 * 1024;

/** Tint per file category. Colors are defined in styles/index.css (`--cat-*`). */
const CATEGORY_CLASSES: Record<FileCategory, string> = {
  image: "bg-cat-image/10 text-cat-image",
  video: "bg-cat-video/10 text-cat-video",
  audio: "bg-cat-audio/10 text-cat-audio",
  document: "bg-cat-document/10 text-cat-document",
  archive: "bg-cat-archive/10 text-cat-archive",
  code: "bg-cat-code/10 text-cat-code",
  binary: "bg-hover text-cat-binary",
};

function CategorySvg({ category }: { category: FileCategory }) {
  switch (category) {
    case "image":
      return <ImageIcon size={18} />;
    case "video":
      return <VideoIcon size={18} />;
    case "audio":
      return <AudioIcon size={18} />;
    case "document":
      return <FileTextIcon size={18} />;
    case "archive":
      return <ArchiveIcon size={18} />;
    case "code":
      return <CodeIcon size={18} />;
    default:
      return <FileIcon size={18} />;
  }
}

export function FileVisual({
  fileName,
  contentType,
  browserFile,
}: {
  fileName: string;
  contentType: string;
  browserFile?: File;
}) {
  const category = detectFileCategory(contentType, fileName);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    if (
      category !== "image" ||
      !browserFile ||
      browserFile.size > MAX_THUMBNAIL_BYTES ||
      typeof URL === "undefined" ||
      typeof URL.createObjectURL !== "function"
    ) {
      setThumbUrl(null);
      return;
    }
    const url = URL.createObjectURL(browserFile);
    setThumbUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [browserFile, category]);

  return (
    <div
      data-category={category}
      className={cn(
        "grid size-[38px] shrink-0 place-items-center overflow-hidden rounded-[10px] border border-border",
        CATEGORY_CLASSES[category] ?? CATEGORY_CLASSES.binary,
      )}
    >
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt=""
          className="block size-full object-cover"
          onError={() => setThumbUrl(null)}
        />
      ) : (
        <CategorySvg category={category} />
      )}
    </div>
  );
}

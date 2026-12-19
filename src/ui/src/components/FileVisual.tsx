import React, { useEffect, useState } from "react";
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
    <div className="cf-file-visual" data-category={category}>
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt=""
          className="cf-file-thumb"
          onError={() => setThumbUrl(null)}
        />
      ) : (
        <CategorySvg category={category} />
      )}
    </div>
  );
}

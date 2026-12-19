/**
 * Lightweight, zero-dependency MIME type and file category resolver for static file hosting.
 */

export type FileCategory =
  | "image"
  | "video"
  | "audio"
  | "document"
  | "archive"
  | "code"
  | "binary";

const MIME_MAP: Record<string, string> = {
  // Web / Text / Code
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".ts": "text/plain; charset=utf-8",
  ".tsx": "text/plain; charset=utf-8",
  ".jsx": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".yaml": "application/yaml; charset=utf-8",
  ".yml": "application/yaml; charset=utf-8",
  ".toml": "application/toml; charset=utf-8",
  ".sh": "text/x-shellscript; charset=utf-8",
  ".py": "text/x-python; charset=utf-8",
  ".go": "text/plain; charset=utf-8",
  ".rs": "text/plain; charset=utf-8",
  ".sql": "application/sql; charset=utf-8",

  // Images
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
  ".heic": "image/heic",

  // Media
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".flac": "audio/flac",
  ".aac": "audio/aac",

  // Fonts
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",

  // Documents, Packages & Archives
  ".pdf": "application/pdf",
  ".zip": "application/zip",
  ".gz": "application/gzip",
  ".tgz": "application/gzip",
  ".tar": "application/x-tar",
  ".xz": "application/x-xz",
  ".zst": "application/zstd",
  ".7z": "application/x-7z-compressed",
  ".rar": "application/vnd.rar",
  ".dmg": "application/x-apple-diskimage",
  ".deb": "application/vnd.debian.binary-package",
  ".rpm": "application/x-rpm",
  ".apk": "application/vnd.android.package-archive",
  ".wasm": "application/wasm",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const ARCHIVE_EXTS = new Set([".zip", ".gz", ".tgz", ".tar", ".xz", ".zst", ".7z", ".rar", ".dmg", ".deb", ".rpm", ".apk"]);
const CODE_EXTS = new Set([".html", ".htm", ".css", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".json", ".xml", ".yaml", ".yml", ".toml", ".sh", ".py", ".go", ".rs", ".sql"]);
const DOC_EXTS = new Set([".pdf", ".txt", ".md", ".csv", ".tsv", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx"]);

/**
 * Infer a Content-Type header value from a filename or path.
 */
export function detectMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  const lastDot = lower.lastIndexOf(".");
  if (lastDot === -1) {
    return "application/octet-stream";
  }
  const ext = lower.slice(lastDot);
  return MIME_MAP[ext] ?? "application/octet-stream";
}

/**
 * Classify a file into a high-level visual category for icons and badges.
 */
export function detectFileCategory(contentType: string, fileName: string = ""): FileCategory {
  const effectiveCt =
    contentType && contentType !== "application/octet-stream"
      ? contentType
      : fileName
        ? detectMimeType(fileName)
        : contentType;
  const ct = (effectiveCt.split(";")[0] ?? "").trim().toLowerCase();
  const lowerName = fileName.toLowerCase();
  const lastDot = lowerName.lastIndexOf(".");
  const ext = lastDot >= 0 ? lowerName.slice(lastDot) : "";

  if (ct.startsWith("image/")) return "image";
  if (ct.startsWith("video/")) return "video";
  if (ct.startsWith("audio/")) return "audio";
  if (ARCHIVE_EXTS.has(ext) || ct.includes("zip") || ct.includes("gzip") || ct.includes("tar") || ct.includes("compressed")) {
    return "archive";
  }
  if (CODE_EXTS.has(ext) || ct.includes("json") || ct.includes("javascript") || ct.includes("yaml") || ct.includes("xml") || ct === "text/html" || ct === "text/css") {
    return "code";
  }
  if (DOC_EXTS.has(ext) || ct === "application/pdf" || ct.startsWith("text/") || ct.includes("officedocument") || ct.includes("msword")) {
    return "document";
  }
  return "binary";
}

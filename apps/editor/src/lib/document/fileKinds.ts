export type FileKind = "word" | "pdf" | "excel" | "code" | "video";

/** 扩展名 → highlight.js 语言名 */
const CODE_LANGUAGES: Record<string, string> = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescript",
  json: "json",
  py: "python",
  java: "java",
  go: "go",
  rs: "rust",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  cs: "csharp",
  rb: "ruby",
  php: "php",
  swift: "swift",
  kt: "kotlin",
  kts: "kotlin",
  sql: "sql",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  yml: "yaml",
  yaml: "yaml",
  xml: "xml",
  html: "xml",
  htm: "xml",
  vue: "xml",
  svg: "xml",
  css: "css",
  scss: "scss",
  less: "less",
  toml: "ini",
  ini: "ini",
  conf: "ini",
};

const KIND_BY_EXTENSION: Record<string, FileKind> = {
  doc: "word",
  docx: "word",
  pdf: "pdf",
  xls: "excel",
  xlsx: "excel",
  csv: "excel",
  mp4: "video",
  webm: "video",
  ogg: "video",
  ogv: "video",
  mov: "video",
  m4v: "video",
  ...Object.fromEntries(Object.keys(CODE_LANGUAGES).map((ext) => [ext, "code" as const])),
};

export const ATTACHMENT_ACCEPT = Object.keys(KIND_BY_EXTENSION)
  .map((ext) => `.${ext}`)
  .join(",");

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"]);

/** 文件选择框接受的图片。和 Word 导入里能嵌进来的格式一致 */
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml,.png,.jpg,.jpeg,.gif,.webp,.bmp,.svg";

export function isImageFile(file: { name: string; type: string }): boolean {
  return /^image\/(png|jpeg|gif|webp|bmp|svg\+xml)$/.test(file.type) || IMAGE_EXTENSIONS.has(fileExtension(file.name));
}

/** 聊天附件用的图片判断。和文档导入的扩展名表分开，避免改变接受规则。 */
export function isChatImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) {
    return true;
  }
  return /\.(png|jpe?g|gif|webp|bmp|heic|heif)$/i.test(file.name);
}

/** 导入入口认图片：相册常只给 image/*，文件名也能认 */
export function isImportImage(file: { name: string; type: string }): boolean {
  return file.type.startsWith("image/") || isImageFile(file);
}

/** 一次导入里，图片走贴图/识别，其余仍按文件导入 */
export function partitionImportFiles<T extends { name: string; type: string }>(files: T[]): { images: T[]; rest: T[] } {
  const images: T[] = [];
  const rest: T[] = [];
  for (const file of files) {
    if (isImportImage(file)) {
      images.push(file);
    } else {
      rest.push(file);
    }
  }
  return { images, rest };
}

export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;

export function fileExtension(name: string): string {
  return name.toLowerCase().match(/\.([^./]+)$/)?.[1] ?? "";
}

export function fileKind(name: string): FileKind | null {
  return KIND_BY_EXTENSION[fileExtension(name)] ?? null;
}

/** 聊天附件用：把常见扩展名收成带颜色的类型 */
export type AttachFileKind =
  | FileKind
  | "markdown"
  | "text"
  | "png"
  | "jpg"
  | "gif"
  | "webp"
  | "svg"
  | "bmp"
  | "file";

export function attachFileKind(name: string): AttachFileKind {
  const ext = fileExtension(name);
  if (ext === "md" || ext === "markdown") {
    return "markdown";
  }
  if (ext === "txt" || ext === "log") {
    return "text";
  }
  if (ext === "jpeg") {
    return "jpg";
  }
  if (ext === "png" || ext === "jpg" || ext === "gif" || ext === "webp" || ext === "svg" || ext === "bmp") {
    return ext;
  }
  return fileKind(name) ?? "file";
}

export function attachFileLabel(kind: AttachFileKind): string {
  if (kind === "word") {
    return "DOC";
  }
  if (kind === "excel") {
    return "XLS";
  }
  if (kind === "markdown") {
    return "MD";
  }
  if (kind === "text") {
    return "TXT";
  }
  if (kind === "file") {
    return "FILE";
  }
  return kind.toUpperCase();
}

export function videoMime(name: string): string {
  switch (fileExtension(name)) {
    case "webm":
      return "video/webm";
    case "ogg":
    case "ogv":
      return "video/ogg";
    case "mov":
      return "video/quicktime";
    default:
      return "video/mp4";
  }
}

export function codeLanguage(name: string): string | undefined {
  return CODE_LANGUAGES[fileExtension(name)];
}

export { formatFileSize } from "@/lib/formatBytes";

import type { AiAttachment, AiChatMessage } from "@myblog/shared";
import type { WikiSource } from "@/lib/ai/sources";
import type EditorJS from "@editorjs/editorjs";
import { t } from "@/i18n";

export type LocalAttachment =
  | { id: string; kind: "image"; name: string; url: string; file?: File }
  | { id: string; kind: "text"; name: string; text: string };

export type ChatBubble = {
  id: string;
  role: "user" | "assistant";
  content: string;
  quote?: string;
  attachments?: LocalAttachment[];
  /** 技能执行结果等系统提示，不当成普通用户气泡 */
  notice?: boolean;
  /** 知识库命中的出处，可跳到页面或文件 */
  sources?: WikiSource[];
};

const TEXT_EXTS = new Set([
  ".txt",
  ".md",
  ".markdown",
  ".json",
  ".csv",
  ".log",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".css",
  ".html",
]);

export const AI_FILE_ACCEPT =
  "image/*,.txt,.md,.markdown,.json,.csv,.log,.ts,.tsx,.js,.jsx,.css,.html,text/plain,application/json";

export function isTextFile(file: File): boolean {
  if (file.type.startsWith("text/") || file.type === "application/json") {
    return true;
  }
  const lower = file.name.toLowerCase();
  return [...TEXT_EXTS].some((ext) => lower.endsWith(ext));
}

export function downloadTextAttachment(file: Extract<LocalAttachment, { kind: "text" }>) {
  const blob = new Blob([file.text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = file.name || "attachment.txt";
  link.rel = "noopener";
  window.document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function aiErrorMessage(message: string): string {
  if (message === "UNAUTHORIZED") {
    return t("ai.sessionExpired");
  }
  if (message === "AI_NOT_CONFIGURED" || message === "FORBIDDEN") {
    return t("ai.notConfigured");
  }
  if (message.includes("未开通")) {
    return t("ai.featureDisabled", { detail: message });
  }
  if (message === "GATEWAY_UNAVAILABLE" || message === "AI_FAILED") {
    return t("ai.gatewayUnavailable");
  }
  if (message === "AI_TIMEOUT") {
    return t("ai.timeout");
  }
  if (message === "AI_EMPTY_BLOCKS" || message === "AI_BAD_JSON") {
    return t("ai.convertFailed");
  }
  if (message === "AI_EMPTY_REPLY" || message === "AI_EMPTY") {
    return t("ai.emptyReply");
  }
  if (message === "AI_EMPTY_PROMPT") {
    return t("ai.emptyQuestion");
  }
  if (message.startsWith("AI_UPSTREAM_")) {
    return t("ai.upstreamError");
  }
  return message;
}

export function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function currentBlockIndex(editor: EditorJS | null, fallback: number): number {
  if (!editor) {
    return fallback;
  }
  try {
    const index = editor.blocks.getCurrentBlockIndex();
    if (typeof index === "number" && index >= 0) {
      return index;
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

export function toApiMessages(list: ChatBubble[]): AiChatMessage[] {
  return list.map((item) => ({ role: item.role, content: item.content }));
}

export function isRemoteFileUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

/** 历史会话和本地写作记录里只回收可再次打开的文件地址。 */
export function storedChatAttachments(raw: unknown): LocalAttachment[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: LocalAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const rec = item as Record<string, unknown>;
    if (rec.kind === "image") {
      const name = String(rec.name ?? "").trim();
      const url = String(rec.url ?? "").trim();
      if (!name || !isRemoteFileUrl(url)) {
        continue;
      }
      out.push({
        id: String(rec.id ?? "").trim() || uid(),
        kind: "image",
        name,
        url,
      });
      continue;
    }
    if (rec.kind === "text") {
      const name = String(rec.name ?? "").trim();
      const text = String(rec.text ?? "");
      if (!name || !text) {
        continue;
      }
      out.push({
        id: String(rec.id ?? "").trim() || uid(),
        kind: "text",
        name,
        text,
      });
    }
  }
  return out;
}

/** 发送成功后把气泡里的图片换成上传后的文件地址，历史记录才能留下来。 */
export function withRemoteImageUrls(local: LocalAttachment[] | undefined, published: AiAttachment[]): LocalAttachment[] | undefined {
  if (!local?.length) {
    return local;
  }
  const urls = published.filter((item): item is Extract<AiAttachment, { kind: "image" }> => item.kind === "image").map((item) => item.url.trim());
  let index = 0;
  let changed = false;
  const next = local.map((item) => {
    if (item.kind !== "image") {
      return item;
    }
    const url = urls[index++];
    if (!url || !isRemoteFileUrl(url) || url === item.url) {
      return item;
    }
    changed = true;
    return { id: item.id, kind: "image" as const, name: item.name, url };
  });
  return changed ? next : local;
}

export function toApiAttachments(list: LocalAttachment[]): AiAttachment[] {
  const out: AiAttachment[] = [];
  for (const item of list) {
    if (item.kind === "text") {
      out.push({ kind: "text", name: item.name, text: item.text });
      continue;
    }
    if (isRemoteFileUrl(item.url)) {
      out.push({ kind: "image", name: item.name, url: item.url.trim() });
    }
  }
  return out;
}

export function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) {
    return true;
  }
  return /\.(png|jpe?g|gif|webp|bmp|heic|heif)$/i.test(file.name);
}

export function buildUserChatContent(input: {
  text: string;
  quote?: string;
  hasAttachments: boolean;
}): string {
  const text = input.text.trim();
  if (input.quote?.trim()) {
    const [quoteLabel, askLabel] = [t("ai.selectedText"), t("ai.myQuestion")];
    return `${quoteLabel}\n${input.quote.trim()}\n\n${askLabel}\n${text || t("ai.selectionPrompt")}`;
  }
  return text || (input.hasAttachments ? t("ai.attachmentsPrompt") : "");
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error(`无法读取：${file.name}`));
    reader.readAsDataURL(file);
  });
}

/** 评论附件会写进页面数据，图片继续用 data URL 预览。 */
export async function parseLocalFiles(files: File[]): Promise<LocalAttachment[]> {
  const out: LocalAttachment[] = [];
  for (const file of files) {
    if (isImageFile(file)) {
      if (file.size > 4_000_000) {
        throw new Error(t("ai.imageTooLarge", { name: file.name }));
      }
      const url = await readDataUrl(file);
      out.push({ id: `${Date.now()}-${file.name}`, kind: "image", name: file.name, url });
      continue;
    }
    if (isTextFile(file)) {
      if (file.size > 200_000) {
        throw new Error(t("ai.textAttachmentTooLarge", { name: file.name }));
      }
      const text = await file.text();
      out.push({ id: `${Date.now()}-${file.name}`, kind: "text", name: file.name, text });
      continue;
    }
    throw new Error(t("ai.unsupportedFile", { name: file.name }));
  }
  return out;
}

/** 聊天附件保留原始 File；预览用 blob 地址，发送前再上传。 */
export async function parseChatFiles(files: File[]): Promise<LocalAttachment[]> {
  const out: LocalAttachment[] = [];
  for (const file of files) {
    if (isImageFile(file)) {
      if (file.size > 4_000_000) {
        throw new Error(t("ai.imageTooLarge", { name: file.name }));
      }
      out.push({
        id: `${Date.now()}-${file.name}`,
        kind: "image",
        name: file.name || "image.png",
        url: URL.createObjectURL(file),
        file,
      });
      continue;
    }
    if (isTextFile(file)) {
      if (file.size > 200_000) {
        throw new Error(t("ai.textAttachmentTooLarge", { name: file.name }));
      }
      const text = await file.text();
      out.push({ id: `${Date.now()}-${file.name}`, kind: "text", name: file.name, text });
      continue;
    }
    throw new Error(t("ai.unsupportedFile", { name: file.name }));
  }
  return out;
}

export function revokeChatPreview(item: LocalAttachment) {
  if (item.kind === "image" && item.url.startsWith("blob:")) {
    URL.revokeObjectURL(item.url);
  }
}

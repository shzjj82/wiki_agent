import type { AiAttachment, AiChatMessage } from "@myblog/shared";
import type { WikiSource } from "@/lib/ai/sources";
import type { ChatProcessState, ChatStep } from "@/lib/ai/chatProcess";
import type EditorJS from "@editorjs/editorjs";
import { t } from "@/i18n";
import { isChatImageFile as isImageFile } from "@/lib/document/fileKinds";
import { chatUid as uid } from "@/lib/uid";
import { uploadChatImage } from "@/store/fileStore";
import { loadSession } from "@/store/remoteStore";

export type LocalAttachment =
  | { id: string; kind: "image"; name: string; url: string; file?: File }
  | { id: string; kind: "text"; name: string; text: string; url?: string; file?: File };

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
  reasoning?: string;
  steps?: ChatStep[];
  /** 按发生顺序排列的思考和工具过程 */
  process?: ChatProcessState;
  /** 这一轮走深度模式，还没收到内容时也先显示思考状态 */
  deep?: boolean;
  /** 这一轮在服务端拆成了多次请求，重新回答时不能只替换最后一次 */
  chained?: boolean;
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
  link.download = extractedDownloadName(file.name);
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

export { chatUid as uid } from "@/lib/uid";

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

/** 预览只打开公开的 https 文件地址，避免把本机或内网地址拿去请求。 */
export function isSafePreviewUrl(url: string): boolean {
  if (!isRemoteFileUrl(url)) {
    return false;
  }
  try {
    const parsed = new URL(url.trim());
    if (parsed.username || parsed.password) {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost")) {
      return true;
    }
    if (parsed.protocol !== "https:") {
      return false;
    }
    if (
      host === "0.0.0.0" ||
      host === "[::1]" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function extractedDownloadName(name: string): string {
  const ext = name.toLowerCase().match(/\.([^./]+)$/)?.[1] ?? "";
  const textLike = new Set(["txt", "md", "markdown", "json", "csv", "log", "ts", "tsx", "js", "jsx", "css", "html", "htm"]);
  if (!name.trim()) {
    return "attachment.txt";
  }
  return !ext || textLike.has(ext) ? name : `${name}.txt`;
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
      const url = String(rec.url ?? "").trim();
      if (!name || !text) {
        continue;
      }
      out.push({
        id: String(rec.id ?? "").trim() || uid(),
        kind: "text",
        name,
        text,
        ...(isSafePreviewUrl(url) ? { url } : {}),
      });
    }
  }
  return out;
}

function takePublished(published: AiAttachment[], used: Set<number>, kind: AiAttachment["kind"], name: string): AiAttachment | null {
  const index = published.findIndex((item, current) => !used.has(current) && item.kind === kind && item.name === name);
  if (index < 0) {
    return null;
  }
  used.add(index);
  return published[index] ?? null;
}

/** 发送成功后把气泡里的文件换成上传后的地址，历史记录才能留下来并预览。 */
export function withRemoteImageUrls(local: LocalAttachment[] | undefined, published: AiAttachment[]): LocalAttachment[] | undefined {
  if (!local?.length) {
    return local;
  }
  const used = new Set<number>();
  let changed = false;
  const next = local.map((item) => {
    const matched = takePublished(published, used, item.kind, item.name);
    if (!matched) {
      return item;
    }
    if (item.kind === "image" && matched.kind === "image") {
      const url = matched.url.trim();
      if (!isRemoteFileUrl(url) || url === item.url) {
        return item;
      }
      changed = true;
      revokeChatPreview(item);
      return { id: item.id, kind: "image" as const, name: item.name, url };
    }
    if (item.kind === "text" && matched.kind === "text") {
      const url = matched.url?.trim() ?? "";
      if (!isSafePreviewUrl(url) || url === item.url) {
        return item;
      }
      changed = true;
      return { id: item.id, kind: "text" as const, name: item.name, text: item.text, url, ...(item.file ? { file: item.file } : {}) };
    }
    return item;
  });
  return changed ? next : local;
}

export function toApiAttachments(list: LocalAttachment[]): AiAttachment[] {
  const out: AiAttachment[] = [];
  for (const item of list) {
    if (item.kind === "text") {
      out.push({
        kind: "text",
        name: item.name,
        text: item.text,
        ...(item.url && isSafePreviewUrl(item.url) ? { url: item.url.trim() } : {}),
      });
      continue;
    }
    if (isRemoteFileUrl(item.url)) {
      out.push({ kind: "image", name: item.name, url: item.url.trim() });
    }
  }
  return out;
}

export { isChatImageFile as isImageFile } from "@/lib/document/fileKinds";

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

function readCommentDataUrl(file: File): Promise<string> {
  return readDataUrl(file);
}

/** 评论附件先用 blob 预览；写入正文前再换成可持久化的地址。 */
export async function parseCommentFiles(files: File[]): Promise<LocalAttachment[]> {
  return parseChatFiles(files);
}

/** 把评论图片收成能写进页面的地址：已上传的保留 https，否则退回 data URL，旧文档仍能打开。 */
export async function persistCommentAttachments(list: LocalAttachment[]): Promise<LocalAttachment[]> {
  const session = loadSession();
  const out: LocalAttachment[] = [];
  for (const item of list) {
    if (item.kind !== "image") {
      out.push(item);
      continue;
    }
    if (isRemoteFileUrl(item.url) || item.url.startsWith("data:image/")) {
      out.push({ id: item.id, kind: "image", name: item.name, url: item.url });
      continue;
    }
    const file = item.file ?? null;
    if (session && file) {
      const remote = await uploadChatImage(session, file).catch(() => null);
      if (remote) {
        revokeChatPreview(item);
        out.push({ id: item.id, kind: "image", name: item.name, url: remote });
        continue;
      }
    }
    if (file) {
      const url = await readCommentDataUrl(file);
      revokeChatPreview(item);
      out.push({ id: item.id, kind: "image", name: item.name, url });
      continue;
    }
    out.push({ id: item.id, kind: "image", name: item.name, url: item.url });
  }
  return out;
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
      out.push({ id: `${Date.now()}-${file.name}`, kind: "text", name: file.name, text, file });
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

export function revokeChatPreviews(list: LocalAttachment[] | undefined) {
  for (const item of list ?? []) {
    revokeChatPreview(item);
  }
}

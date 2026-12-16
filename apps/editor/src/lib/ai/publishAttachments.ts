import type { AiAttachment } from "@myblog/shared";
import { isRemoteFileUrl, type LocalAttachment } from "@/lib/ai/chat";
import { uploadChatImage } from "@/store/fileStore";
import { loadSession } from "@/store/remoteStore";
import { t } from "@/i18n";

const DATA_URL = /^data:(image\/[a-z0-9.+-]+)(?:;[a-z0-9._=-]+)*;base64,([\s\S]+)$/i;

export function filesFromClipboard(data: DataTransfer | null): File[] {
  if (!data) {
    return [];
  }
  const fromFiles = Array.from(data.files ?? []);
  if (fromFiles.length) {
    return fromFiles;
  }
  const out: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file") {
      continue;
    }
    const file = item.getAsFile();
    if (file) {
      out.push(file);
    }
  }
  return out;
}

export function fileFromDataUrl(dataUrl: string, name: string): File | null {
  const match = DATA_URL.exec(dataUrl.trim());
  if (!match) {
    return null;
  }
  const mime = match[1] ?? "image/png";
  const binary = atob((match[2] ?? "").replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const ext = mime.split("/")[1]?.replace("jpeg", "jpg") || "png";
  const fileName = name.trim() || `image.${ext}`;
  return new File([bytes], fileName, { type: mime });
}

function fileOf(item: Extract<LocalAttachment, { kind: "image" }>): File | null {
  if (item.file) {
    return item.file;
  }
  if (item.url.startsWith("data:image/")) {
    return fileFromDataUrl(item.url, item.name);
  }
  return null;
}

/** 聊天图片必须先上传成文件地址；不会把 base64 发给对话接口。 */
export async function publishChatAttachments(list: LocalAttachment[]): Promise<AiAttachment[]> {
  const session = loadSession();
  const out: AiAttachment[] = [];
  for (const item of list) {
    if (item.kind !== "image") {
      out.push({ kind: "text", name: item.name, text: item.text });
      continue;
    }
    const url = item.url.trim();
    if (isRemoteFileUrl(url)) {
      out.push({ kind: "image", name: item.name, url });
      continue;
    }
    const file = fileOf(item);
    if (!file) {
      throw new Error(t("ai.imageUploadFailed", { name: item.name }));
    }
    if (!session) {
      throw new Error("UNAUTHORIZED");
    }
    const remote = await uploadChatImage(session, file);
    if (!remote) {
      throw new Error(t("ai.imageUploadFailed", { name: item.name }));
    }
    out.push({ kind: "image", name: item.name, url: remote });
  }
  return out;
}

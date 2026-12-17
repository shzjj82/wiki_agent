import type { AiAttachment } from "@myblog/shared";
import { parseChatFiles, uid, type LocalAttachment } from "@/lib/ai/chat";
import { readFileText } from "@/lib/document/fileText";
import { fileExtension } from "@/lib/document/fileKinds";
import { t } from "@/i18n";

export const MESSAGE_LIMIT = 8000;

export function capImages(list: AiAttachment[]): AiAttachment[] {
  let images = 0;
  return list.filter((item) => {
    if (item.kind !== "image") {
      return true;
    }
    images += 1;
    return images <= 6;
  });
}

export async function readUpload(files: File[]): Promise<LocalAttachment[]> {
  const plain: File[] = [];
  const out: LocalAttachment[] = [];
  for (const file of files) {
    const ext = fileExtension(file.name);
    if (ext === "docx" || ext === "xlsx" || ext === "xls" || ext === "csv") {
      const text = (await readFileText(file)).trim();
      if (!text) {
        throw new Error(t("document.emptyImport"));
      }
      out.push({ id: uid(), kind: "text", name: file.name, text, file });
      continue;
    }
    plain.push(file);
  }
  if (plain.length) {
    out.push(...(await parseChatFiles(plain)));
  }
  return out;
}

const UPLOADED_LABELS = ["上传的文件", "上傳的檔案", "Uploaded files", "アップロードしたファイル", "올린 파일"];
const QUESTION_LABELS = ["问题", "問題", "Question", "質問", "질문"];
const ATTACH_FALLBACKS = [
  "请结合我上传的附件聊聊怎么写。",
  "請結合我上傳的附件聊聊怎麼寫。",
  "Help me write based on the attachments I uploaded.",
  "アップロードした添付を踏まえて、書き方を一緒に考えてください。",
  "올린 첨부를 보고 어떻게 쓸지 같이 이야기해 주세요.",
];

export function userContent(question: string, files: LocalAttachment[] | undefined, uploadedLabel: string, questionLabel: string, fallback: string): string {
  const ask = question.trim();
  const uploaded = (files ?? [])
    .flatMap((file) => (file.kind === "text" && file.text.trim() ? [`《${file.name}》\n${file.text.trim()}`] : []))
    .join("\n\n");
  if (!uploaded) {
    return ask;
  }
  const questionPart = `${questionLabel}\n${ask || fallback}`;
  const room = MESSAGE_LIMIT - questionPart.length - 2;
  const filePart = `${uploadedLabel}\n${uploaded}`.slice(0, Math.max(0, room));
  return `${filePart}\n\n${questionPart}`;
}

function parseNamedFiles(part: string): { name: string; text: string }[] {
  const files: { name: string; text: string }[] = [];
  const pattern = /《([^》\n]+)》\n([\s\S]*?)(?=\n\n《|$)/g;
  for (const match of part.matchAll(pattern)) {
    const name = match[1]?.trim() ?? "";
    const text = match[2]?.trim() ?? "";
    if (name && text) {
      files.push({ name, text });
    }
  }
  return files;
}

/** 历史会话里，带附件的提问会把文件正文写进 content。展示时拆回原问题和文件。 */
export function unpackStoredFileAsk(content: string): { ask: string; files: { name: string; text: string }[] } | null {
  const text = content.trim();
  const uploaded = UPLOADED_LABELS.find((label) => text.startsWith(`${label}\n`) || text === label);
  if (!uploaded) {
    return null;
  }
  let filePart = text.slice(uploaded.length).trim();
  let ask = "";
  for (const label of QUESTION_LABELS) {
    const marker = `\n\n${label}\n`;
    const at = text.lastIndexOf(marker);
    if (at < uploaded.length) {
      continue;
    }
    filePart = text.slice(uploaded.length, at).trim();
    ask = text.slice(at + marker.length).trim();
    break;
  }
  const files = parseNamedFiles(filePart);
  if (!files.length) {
    return null;
  }
  if (ATTACH_FALLBACKS.includes(ask)) {
    ask = "";
  }
  return { ask, files };
}

export function historyFileTitle(title: string): string {
  const text = title.trim();
  if (!UPLOADED_LABELS.some((label) => text.startsWith(label))) {
    return text;
  }
  const names = [...text.matchAll(/《([^》\n]+)》/g)].map((match) => match[1]?.trim()).filter((name): name is string => Boolean(name));
  return names.join("、") || text;
}

export function skillErrorMessage(code: string): string {
  if (code === "DESKTOP_ONLY") {
    return t("wikiAsk.skillDesktopOnly");
  }
  if (code === "COMMAND_TIMEOUT") {
    return t("wikiAsk.skillTimeout");
  }
  return t("wikiAsk.skillFailed");
}

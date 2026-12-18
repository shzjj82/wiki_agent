import type { LocalAttachment } from "@/lib/ai/chat";

/** 划词评论写在词本身的标签上，正文保存时一起带走，不另开接口。 */
export const COMMENT_MARK = "cdx-comment";
const MAX_QUOTE = 80;
const MAX_NOTE = 500;

export function commentSelection(value: string): string {
  return value.replace(/[\u200b\ufeff]/g, "").replace(/\s+/g, " ").trim();
}

export function commentQuote(value: string): string {
  return commentSelection(value).slice(0, MAX_QUOTE);
}

export function commentNote(value: string): string {
  return value.replace(/\u0000/g, "").trim().slice(0, MAX_NOTE);
}

export function findCommentMark(node: Node | null): HTMLElement | null {
  const element = node instanceof Element ? node : node?.parentElement ?? null;
  const mark = element?.closest("mark");
  return mark?.classList.contains(COMMENT_MARK) ? mark : null;
}

export type CommentRecord = {
  id: string;
  text: string;
  createdAt: number;
  attachments?: LocalAttachment[];
};

function commentId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sortRecords(records: CommentRecord[]): CommentRecord[] {
  return [...records].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

function parseRecords(raw: string | null): CommentRecord[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") {
        return [];
      }
      const record = item as { id?: unknown; text?: unknown; createdAt?: unknown; attachments?: unknown };
      const text = typeof record.text === "string" ? commentNote(record.text) : "";
      const id = typeof record.id === "string" && record.id ? record.id : "";
      const createdAt = typeof record.createdAt === "number" && Number.isFinite(record.createdAt) ? record.createdAt : 0;
      const attachments = parseAttachments(record.attachments);
      if (!id || (!text && attachments.length === 0)) {
        return [];
      }
      return [{ id, text, createdAt, ...(attachments.length ? { attachments } : {}) }];
    });
  } catch {
    return [];
  }
}

/** 一个词上的全部评论，按发布时间从早到晚。旧数据里只有一条文字时，也当成一条记录。 */
export function commentRecords(mark: HTMLElement): CommentRecord[] {
  const stored = sortRecords(parseRecords(mark.getAttribute("data-comments")));
  if (stored.length > 0) {
    return stored;
  }
  const legacy = commentNote(mark.getAttribute("data-comment") ?? "");
  if (!legacy) {
    return [];
  }
  return [{ id: mark.getAttribute("data-comment-id") || commentId(), text: legacy, createdAt: 0 }];
}

function writeRecords(mark: HTMLElement, records: CommentRecord[]) {
  mark.classList.add(COMMENT_MARK);
  if (!mark.getAttribute("data-comment-id")) {
    mark.setAttribute("data-comment-id", commentId());
  }
  const sorted = sortRecords(records);
  if (sorted.length === 0) {
    mark.removeAttribute("data-comments");
    mark.removeAttribute("data-comment");
    return;
  }
  const now = Date.now();
  const stamped = sorted.map((item, index) => (item.createdAt ? item : { ...item, createdAt: now + index }));
  mark.setAttribute("data-comments", JSON.stringify(sortRecords(stamped)));
  mark.removeAttribute("data-comment");
}

/** 旧评论没有发布时间时补上一次，之后编辑不再改这个时间。 */
export function backfillCommentTimes(mark: HTMLElement): boolean {
  const records = commentRecords(mark);
  if (records.length === 0 || records.every((item) => item.createdAt)) {
    return false;
  }
  writeRecords(mark, records);
  return true;
}

function parseAttachments(value: unknown): LocalAttachment[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const files: LocalAttachment[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const file = item as { id?: unknown; kind?: unknown; name?: unknown; url?: unknown; text?: unknown; file?: unknown };
    if (typeof file.id !== "string" || typeof file.name !== "string") {
      continue;
    }
    if (file.kind === "image" && typeof file.url === "string" && /^(data:image\/|blob:|https?:\/\/)/i.test(file.url)) {
      files.push({ id: file.id, kind: "image", name: file.name, url: file.url, ...(file.file instanceof File ? { file: file.file } : {}) });
      continue;
    }
    if (file.kind === "text" && typeof file.text === "string") {
      files.push({ id: file.id, kind: "text", name: file.name, text: file.text });
    }
  }
  return files;
}

export function addCommentRecord(
  mark: HTMLElement,
  note: string,
  createdAt = Date.now(),
  attachments: LocalAttachment[] = [],
): CommentRecord | null {
  const text = commentNote(note);
  const files = parseAttachments(attachments);
  if (!text && files.length === 0) {
    return null;
  }
  const record: CommentRecord = { id: commentId(), text, createdAt, ...(files.length ? { attachments: files } : {}) };
  writeRecords(mark, [...commentRecords(mark), record]);
  return record;
}

/** 只改内容和附件。发布时间留在原来的位置，顺序不变。 */
export function updateCommentRecord(mark: HTMLElement, id: string, note: string, attachments?: LocalAttachment[]): boolean {
  const text = commentNote(note);
  const records = commentRecords(mark);
  const index = records.findIndex((item) => item.id === id);
  if (index < 0) {
    return false;
  }
  const current = records[index];
  if (!current) {
    return false;
  }
  const files = attachments === undefined ? (current.attachments ?? []) : parseAttachments(attachments);
  if (!text && files.length === 0) {
    return false;
  }
  records[index] = { ...current, text, ...(files.length ? { attachments: files } : { attachments: undefined }) };
  writeRecords(mark, records);
  return true;
}

export function deleteCommentRecord(mark: HTMLElement, id: string): CommentRecord[] {
  const records = commentRecords(mark).filter((item) => item.id !== id);
  writeRecords(mark, records);
  return commentRecords(mark);
}

export function sameCommentMark(range: Range): HTMLElement | null {
  const start = findCommentMark(range.startContainer);
  const end = findCommentMark(range.endContainer);
  return start && start === end ? start : null;
}

/** 给当前选区再加一条评论。已经有划词时追加到这个词上，不另起一条高亮。 */
export function applyComment(
  range: Range,
  note: string,
  createdAt = Date.now(),
  attachments: LocalAttachment[] = [],
): HTMLElement | null {
  const text = commentNote(note);
  const files = parseAttachments(attachments);
  if (!text && files.length === 0) {
    return null;
  }
  const existing = sameCommentMark(range);
  if (existing) {
    addCommentRecord(existing, text, createdAt, files);
    return existing;
  }
  const selected = commentSelection(range.toString());
  if (!selected || selected.length > MAX_QUOTE) {
    return null;
  }
  const mark = document.createElement("mark");
  mark.classList.add(COMMENT_MARK);
  mark.setAttribute("data-comment-id", commentId());
  const contents = range.extractContents();
  mark.append(contents);
  range.insertNode(mark);
  addCommentRecord(mark, text, createdAt, files);
  return mark;
}

export function removeComment(mark: HTMLElement) {
  const parent = mark.parentNode;
  if (!parent) {
    return;
  }
  while (mark.firstChild) {
    parent.insertBefore(mark.firstChild, mark);
  }
  parent.removeChild(mark);
}

export function notifyCommentChange(node: Node) {
  const element = node instanceof Element ? node : node.parentElement;
  const host = element?.closest<HTMLElement>("[contenteditable='true']");
  host?.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

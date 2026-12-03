import type { EditorJsDocument } from "@myblog/shared";

/**
 * 聚焦后的正文和离开时再保存的正文是否同一份。
 * 空块在聚焦时会变成 <br>、失焦时可能又变回去。这和用户改字不是一回事。
 */
export function equivalentDocument(left: EditorJsDocument, right: EditorJsDocument): boolean {
  const a = left.blocks ?? [];
  const b = right.blocks ?? [];
  if (a.length !== b.length) {
    return false;
  }
  return a.every((block, index) => {
    const other = b[index];
    if (!other || block.type !== other.type) {
      return false;
    }
    if (block.id && other.id && block.id !== other.id) {
      return false;
    }
    return blockDataEquivalent(block.type, block.data, other.data);
  });
}

function blockDataEquivalent(type: string, left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  if (type === "pageLink") {
    return String(left.pageId ?? "") === String(right.pageId ?? "") && String(left.slug ?? "") === String(right.slug ?? "");
  }
  if (type === "todo") {
    return todoEquivalent(left, right, false);
  }
  if (type === "code" || type === "image" || type === "attachment" || type === "video" || type === "delimiter") {
    return JSON.stringify(left) === JSON.stringify(right);
  }
  return JSON.stringify(normalizeData(left)) === JSON.stringify(normalizeData(right));
}

/** 浏览器塞进空标题、空段落的占位，和真正的换行分开。 */
function normalizeEditableHtml(value: string): string {
  return value
    .replace(/[\u200b\ufeff]/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/div>\s*<div>/gi, "\n")
    .replace(/<\/?div>/gi, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n+$/g, "")
    .trim();
}

function normalizeData(value: unknown): unknown {
  if (typeof value === "string") {
    return normalizeEditableHtml(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeData(item));
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = normalizeData(item);
  }
  return out;
}

function todoIdentity(data: Record<string, unknown>): { notify: boolean; listId: string; ids: string[]; pending: string } {
  const items = Array.isArray(data.items) ? data.items : [];
  const ids = new Set<string>();
  if (Array.isArray(data.ids)) {
    for (const id of data.ids) {
      if (typeof id === "string" && id) {
        ids.add(id);
      }
    }
  }
  const pending: string[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") {
      continue;
    }
    const item = raw as Record<string, unknown>;
    const remoteId = typeof item.remoteId === "string" ? item.remoteId.trim() : "";
    const text = String(item.text ?? "").trim();
    if (remoteId) {
      ids.add(remoteId);
    } else if (text) {
      pending.push(JSON.stringify([text, item.status ?? "", item.start ?? "", item.end ?? "", item.content ?? ""]));
    }
  }
  return {
    notify: Boolean(data.notify),
    listId: typeof data.listId === "string" ? data.listId : "",
    ids: [...ids].sort(),
    pending: pending.sort().join("|"),
  };
}

function todoEquivalent(left: Record<string, unknown>, right: Record<string, unknown>, unloaded: boolean): boolean {
  const saved = todoIdentity(left);
  const base = todoIdentity(right);
  if (saved.notify !== base.notify || saved.listId !== base.listId || saved.pending !== base.pending) {
    return false;
  }
  if (saved.ids.length === base.ids.length && saved.ids.every((id, index) => id === base.ids[index])) {
    return true;
  }
  // 任务还没填回块里时 id 是空的。只在和服务器原稿比时放过；两份编辑器结果之间空掉就是删了。
  return unloaded && (saved.ids.length === 0 || base.ids.length === 0);
}

function documentEquivalent(left: EditorJsDocument, right: EditorJsDocument, unloadedTodos: boolean): boolean {
  const a = left.blocks ?? [];
  const b = right.blocks ?? [];
  if (a.length !== b.length) {
    return false;
  }
  return a.every((block, index) => {
    const other = b[index];
    if (!other || block.type !== other.type || (block.id && other.id && block.id !== other.id)) {
      return false;
    }
    if (block.type === "todo") {
      return todoEquivalent(block.data, other.data, unloadedTodos);
    }
    return blockDataEquivalent(block.type, block.data, other.data);
  });
}

function todoShrunk(before: EditorJsDocument, after: EditorJsDocument): boolean {
  const opened = before.blocks ?? [];
  const next = after.blocks ?? [];
  const count = Math.max(opened.length, next.length);
  for (let index = 0; index < count; index += 1) {
    const prev = opened[index];
    const now = next[index];
    if (prev?.type !== "todo" || now?.type !== "todo") {
      continue;
    }
    const previousIds = todoIdentity(prev.data).ids;
    const nextIds = todoIdentity(now.data).ids;
    if (previousIds.length > 0 && nextIds.length < previousIds.length && nextIds.every((id) => previousIds.includes(id))) {
      return true;
    }
  }
  return false;
}

/**
 * 这一页聚焦之后记下来的正文，和离开（失焦）时再保存的正文，是不是同一份。
 * 打开时编辑器会自动聚焦，切走时会失焦；只有两份正文对不上，才需要 PUT。
 * server 是打开时的服务器原稿，用来忽略「待办 id 还没加载」这种空差异。
 */
export function unchangedDocument(opened: EditorJsDocument | null, next: EditorJsDocument, server: EditorJsDocument | null): boolean {
  if (opened && equivalentDocument(next, opened)) {
    return true;
  }
  if (!server || !documentEquivalent(next, server, true)) {
    return false;
  }
  if (!opened) {
    return true;
  }
  return !todoShrunk(opened, next);
}

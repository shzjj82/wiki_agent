import type { EditorJsDocument } from "@myblog/shared";
import { sameDocument } from "@/lib/document/merge";
import type { RemoteSession } from "./remoteStore";
import { openIndexedDb } from "./indexedDb";

/** 登录后的文章草稿。当前正文是最新快照，基准是上次和服务器对齐的那一版。 */
export type PageDraft = {
  key: string;
  user: string;
  pageId: string;
  title: string;
  parentId: string | null;
  teamId: string | null;
  body: EditorJsDocument;
  baseUpdatedAt: string;
  baseBody: EditorJsDocument;
  dirty: boolean;
  savedAt: string;
};

const DB_NAME = "editor-drafts";
const STORE = "drafts";
/** 同步副本。网页关标签、H5 切走时 IndexedDB 事务可能来不及提交。 */
const LOCAL_KEY = "editor:page-drafts";

export function draftUser(session: RemoteSession): string {
  return session.accountId || session.username;
}

function draftKey(user: string, pageId: string): string {
  return `${user}\u0000${pageId}`;
}

function cloneDraft(draft: Omit<PageDraft, "key">): PageDraft {
  const row: PageDraft = { ...draft, key: draftKey(draft.user, draft.pageId) };
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(row);
    } catch {
      // 含不可克隆代理对象时回退到 JSON 深拷贝
    }
  }
  return JSON.parse(JSON.stringify(row)) as PageDraft;
}

/** 解析结果。localStorage 原文没变就直接用，避免每次打字都把整份草稿表再解析一遍。 */
let mapMemory: Record<string, PageDraft> | null = null;
let mapRaw: string | null = null;

function readMap(): Record<string, PageDraft> {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LOCAL_KEY);
  } catch {
    return mapMemory ? { ...mapMemory } : {};
  }
  if (mapMemory && raw === mapRaw) {
    return mapMemory;
  }
  mapRaw = raw;
  if (!raw) {
    mapMemory = {};
    return mapMemory;
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, PageDraft>;
    mapMemory = parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    mapMemory = {};
  }
  return mapMemory;
}

function putLocalRow(row: PageDraft): PageDraft {
  // readMap() 已按 localStorage 原文比对缓存；同页签打字时 O(1) 复用，跨页签写入仍会重新解析
  const map = { ...readMap() };
  const chosen = chooseDraft(map[row.key] ?? null, row) ?? row;
  map[chosen.key] = chosen;
  writeMap(map);
  return chosen;
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === LOCAL_KEY) {
      mapMemory = null;
      mapRaw = null;
    }
  });
}

function writeMap(map: Record<string, PageDraft>): void {
  const raw = JSON.stringify(map);
  try {
    localStorage.setItem(LOCAL_KEY, raw);
    mapMemory = map;
    mapRaw = raw;
  } catch {
    const dirtyOnly = Object.fromEntries(Object.entries(map).filter(([, row]) => row.dirty));
    try {
      const dirtyRaw = JSON.stringify(dirtyOnly);
      localStorage.setItem(LOCAL_KEY, dirtyRaw);
      mapMemory = dirtyOnly;
      mapRaw = dirtyRaw;
    } catch {
      // 这一页超出本机配额时，仍交给 IndexedDB
    }
  }
}

/**
 * IndexedDB 和 localStorage 里可能各有一份。
 * 正文一样时，留对齐过更新服务器版本的那份，避免旧基准把新提交盖掉。
 * 正文不一样时，留本机写入时间更新的那份。
 */
export function chooseDraft(left: PageDraft | null, right: PageDraft | null): PageDraft | null {
  if (!left) {
    return right;
  }
  if (!right) {
    return left;
  }
  if (sameDocument(left.body, right.body)) {
    const byBase = left.baseUpdatedAt.localeCompare(right.baseUpdatedAt);
    if (byBase !== 0) {
      return byBase > 0 ? left : right;
    }
    if (left.dirty !== right.dirty) {
      return left.dirty ? right : left;
    }
    return left.savedAt >= right.savedAt ? left : right;
  }
  if (left.savedAt !== right.savedAt) {
    return left.savedAt > right.savedAt ? left : right;
  }
  if (left.dirty !== right.dirty) {
    return left.dirty ? left : right;
  }
  return left.baseUpdatedAt >= right.baseUpdatedAt ? left : right;
}

/** 当前账号这一页在 localStorage 里的快照。没有则是 null。 */
export function readDraftLocal(user: string, pageId: string): PageDraft | null {
  return readMap()[draftKey(user, pageId)] ?? null;
}

/**
 * 立刻把这一页写成独立快照。桌面、网页和 H5 都走浏览器存储，不依赖桌面壳。
 * 同一页只保留一份，后一次盖掉前一次。
 */
export function writeDraftNow(draft: Omit<PageDraft, "key">): PageDraft {
  return putLocalRow(cloneDraft(draft));
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= openIndexedDb(
    DB_NAME,
    1,
    (db) => {
      const store = db.createObjectStore(STORE, { keyPath: "key" });
      store.createIndex("user", "user", { unique: false });
    },
    () => {
      dbPromise = null;
    },
  );
  return dbPromise;
}

function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = run(tx.objectStore(STORE));
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? request.error);
      }),
  );
}

async function readDraftDb(user: string, pageId: string): Promise<PageDraft | null> {
  const found = (await withStore("readonly", (store) => store.get(draftKey(user, pageId)))) as PageDraft | undefined;
  return found ?? null;
}

async function listDraftDb(user: string): Promise<PageDraft[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).index("user").getAll(user);
    request.onsuccess = () => resolve(request.result as PageDraft[]);
    request.onerror = () => reject(request.error);
  });
}

export async function readDraft(user: string, pageId: string): Promise<PageDraft | null> {
  const local = readDraftLocal(user, pageId);
  try {
    return chooseDraft(await readDraftDb(user, pageId), local);
  } catch {
    return local;
  }
}

export async function writeDraft(draft: Omit<PageDraft, "key">): Promise<void> {
  const incoming = cloneDraft(draft);
  const stored = await readDraftDb(draft.user, draft.pageId).catch(() => null);
  const chosen = chooseDraft(chooseDraft(stored, readDraftLocal(draft.user, draft.pageId)), incoming) ?? incoming;
  putLocalRow(chosen);
  try {
    await withStore("readwrite", (store) => store.put(chosen));
  } catch {
    // IndexedDB 在部分 H5 里不可用时，localStorage 里已经有这一页
  }
}

export async function listDirtyDrafts(user: string): Promise<PageDraft[]> {
  const merged = new Map<string, PageDraft>();
  try {
    for (const row of await listDraftDb(user)) {
      merged.set(row.key, row);
    }
  } catch {
    // 只用同步副本
  }
  for (const row of Object.values(readMap())) {
    if (row.user !== user) {
      continue;
    }
    const previous = merged.get(row.key) ?? null;
    const chosen = chooseDraft(previous, row);
    if (chosen) {
      merged.set(row.key, chosen);
    }
  }
  return [...merged.values()].filter((item) => item.dirty);
}

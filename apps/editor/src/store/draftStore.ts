import type { EditorJsDocument } from "@myblog/shared";
import type { RemoteSession } from "./remoteStore";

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

export function draftUser(session: RemoteSession): string {
  return session.accountId || session.username;
}

function draftKey(user: string, pageId: string): string {
  return `${user}\u0000${pageId}`;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: "key" });
      store.createIndex("user", "user", { unique: false });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = run(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readDraft(user: string, pageId: string): Promise<PageDraft | null> {
  const found = (await withStore("readonly", (store) => store.get(draftKey(user, pageId)))) as PageDraft | undefined;
  return found ?? null;
}

export async function writeDraft(draft: Omit<PageDraft, "key">): Promise<void> {
  const row: PageDraft = { ...draft, key: draftKey(draft.user, draft.pageId) };
  await withStore("readwrite", (store) => store.put(row));
}

export async function listDirtyDrafts(user: string): Promise<PageDraft[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).index("user").getAll(user);
    request.onsuccess = () => {
      const rows = (request.result as PageDraft[]).filter((item) => item.dirty);
      resolve(rows);
    };
    request.onerror = () => reject(request.error);
  });
}

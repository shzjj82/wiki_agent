import type { EditorJsDocument } from "@myblog/shared";
import { starterArticleDocument } from "@myblog/shared";
import { titleFromBody, type EditorPage, type PageNode } from "@/lib/document/pageModel";
import { documentVersion, editorClientId } from "@/lib/document/version";
import { t } from "@/i18n";
import { request, WIKI_APP_CODE, type RemoteSession } from "./remoteSession";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function toNode(raw: unknown): PageNode | null {
  const row = asRecord(raw);
  const code = row.appCode ?? row.app_code;
  if (typeof code === "string" && code !== WIKI_APP_CODE) {
    return null;
  }
  const id = typeof row.id === "string" ? row.id : "";
  if (!id) {
    return null;
  }
  const parent = row.parentId;
  const rawTeam = row.teamId ?? row.team_id;
  const updatedAt = typeof row.updatedAt === "string" ? row.updatedAt : "";
  const version = documentVersion({ version: row.version, updatedAt });
  return {
    id,
    title: typeof row.title === "string" && row.title.trim() ? row.title : t("common.untitled"),
    parentId: typeof parent === "string" ? parent : null,
    updatedAt,
    version,
    teamId: typeof rawTeam === "string" && rawTeam ? rawTeam : null,
  };
}

function toPage(raw: unknown): EditorPage | null {
  const node = toNode(raw);
  if (!node) {
    return null;
  }
  const row = asRecord(raw);
  const body = row.body;
  const document =
    body && typeof body === "object" && Array.isArray((body as EditorJsDocument).blocks)
      ? (body as EditorJsDocument)
      : starterArticleDocument();
  return { ...node, body: document };
}

const WIKI_DOCUMENTS = "/wiki/documents";

export async function listRemote(session: RemoteSession): Promise<PageNode[]> {
  const data = await request<{ posts?: unknown[]; documents?: unknown[] }>(
    session,
    "GET",
    `${WIKI_DOCUMENTS}?scope=mine&tree=1`,
  );
  const rows = data.posts ?? data.documents ?? [];
  return rows.map(toNode).filter((item): item is PageNode => item !== null);
}

/** 远程文档里记着的本地 uuid，用来防止同一页被新建两次 */
export async function listRemoteClientIds(session: RemoteSession): Promise<Map<string, string>> {
  const data = await request<{ posts?: unknown[]; documents?: unknown[] }>(
    session,
    "GET",
    `${WIKI_DOCUMENTS}?scope=mine&tree=1`,
  );
  const map = new Map<string, string>();
  for (const raw of data.posts ?? data.documents ?? []) {
    const node = toNode(raw);
    const clientId = asRecord(asRecord(raw).props).clientId;
    if (node && typeof clientId === "string" && clientId) {
      map.set(clientId, node.id);
    }
  }
  return map;
}

export async function createRemoteFromLocal(
  session: RemoteSession,
  input: { clientId: string; parentId: string | null; title: string },
): Promise<string> {
  const data = await request<{ post?: unknown; document?: unknown }>(session, "POST", WIKI_DOCUMENTS, {
    title: input.title || t("common.untitled"),
    type: "life",
    kind: "article",
    parentId: input.parentId,
    summary: "",
    coverUrl: "",
    props: { clientId: input.clientId },
    body: starterArticleDocument(),
  });
  const node = toNode(data.post ?? data.document);
  if (!node) {
    throw new Error(t("store.failedToCreatePage"));
  }
  return node.id;
}

export async function loadRemote(session: RemoteSession, id: string): Promise<EditorPage> {
  const data = await request<{ post?: unknown; document?: unknown }>(session, "GET", `${WIKI_DOCUMENTS}/id/${encodeURIComponent(id)}`);
  const page = toPage(data.post ?? data.document);
  if (!page) {
    throw new Error(t("store.pageNotFound"));
  }
  return page;
}

export async function createRemote(
  session: RemoteSession,
  parentId: string | null,
  teamId?: string | null,
  seed?: { title?: string; body?: EditorJsDocument; props?: Record<string, unknown> },
): Promise<EditorPage> {
  const body = seed?.body ?? starterArticleDocument();
  const title = seed?.title?.trim() || titleFromBody(body) || t("common.untitled");
  const data = await request<{ post?: unknown; document?: unknown }>(session, "POST", WIKI_DOCUMENTS, {
    title,
    type: "life",
    kind: "article",
    parentId,
    summary: "",
    coverUrl: "",
    props: seed?.props ?? {},
    body,
    ...(teamId ? { teamId } : {}),
  });
  const page = toPage(data.post ?? data.document);
  if (!page) {
    throw new Error(t("store.failedToCreatePage"));
  }
  return { ...page, title, body: page.body.blocks.length > 0 ? page.body : body };
}

/** 网关启用版本检查后，基准过旧时返回这个代码（HTTP 409） */
export const VERSION_CONFLICT = "VERSION_CONFLICT";

/** `baseVersion` / `baseUpdatedAt`：这次修改所依据的服务端时间戳版本；`clientId` 用于服务端广播时识别本标签页自保存。 */
export async function saveRemote(
  session: RemoteSession,
  page: EditorPage,
  props: Record<string, unknown> = {},
  baseUpdatedAt?: string,
  baseVersion?: number,
): Promise<EditorPage> {
  const title = titleFromBody(page.body);
  const expectedVersion =
    typeof baseVersion === "number" && Number.isFinite(baseVersion) && baseVersion > 0
      ? Math.trunc(baseVersion)
      : baseUpdatedAt
        ? documentVersion(baseUpdatedAt)
        : 0;
  const data = await request<{ post?: unknown; document?: unknown }>(session, "PUT", `${WIKI_DOCUMENTS}/${encodeURIComponent(page.id)}`, {
    title,
    type: "life",
    kind: "article",
    parentId: page.parentId,
    summary: "",
    coverUrl: "",
    props,
    body: page.body,
    clientId: editorClientId(),
    ...(page.teamId !== undefined ? { teamId: page.teamId } : {}),
    ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
    ...(expectedVersion > 0 ? { baseVersion: expectedVersion } : {}),
  });
  const saved = toPage(data.post ?? data.document);
  if (saved) {
    return saved;
  }
  const now = Date.now();
  return { ...page, title, updatedAt: new Date(now).toISOString(), version: now };
}

export async function reparentRemote(session: RemoteSession, id: string, parentId: string | null): Promise<void> {
  await request<null>(session, "PUT", `${WIKI_DOCUMENTS}/id/${encodeURIComponent(id)}/parent`, { parentId });
}

export async function removeRemote(session: RemoteSession, id: string): Promise<void> {
  try {
    await request<null>(session, "DELETE", `${WIKI_DOCUMENTS}/${encodeURIComponent(id)}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message.includes("404") || message.includes("不存在") || message.includes("NOT_FOUND")) {
      return;
    }
    throw err;
  }
}

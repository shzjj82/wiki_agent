import type { EditorJsDocument } from "@myblog/shared";
import { mergeDocuments, sameDocument, type MergeResult } from "./merge";

export type SyncPlan =
  | { kind: "unchanged" }
  | { kind: "upload"; body: EditorJsDocument }
  | { kind: "conflict"; result: MergeResult };

/**
 * 用上次对齐的基准比较本机和服务器。
 * 个人文章同一块冲突时留本机；团队文章把冲突交回界面。
 */
export function planDraftSync(input: {
  baseBody: EditorJsDocument;
  localBody: EditorJsDocument;
  latestBody: EditorJsDocument;
  personal: boolean;
}): SyncPlan {
  const { baseBody, localBody, latestBody, personal } = input;
  if (sameDocument(localBody, latestBody)) {
    return { kind: "unchanged" };
  }
  if (sameDocument(latestBody, baseBody)) {
    return { kind: "upload", body: localBody };
  }
  const result = mergeDocuments(baseBody, localBody, latestBody);
  if (result.conflicts.length === 0 || personal) {
    return { kind: "upload", body: result.build({}, "ours") };
  }
  return { kind: "conflict", result };
}

/** 父页面先于子页面。同级按本机写入时间。 */
export function orderDrafts<T extends { pageId: string; parentId: string | null; savedAt: string }>(drafts: T[]): T[] {
  const byId = new Map(drafts.map((item) => [item.pageId, item]));
  const seen = new Set<string>();
  const out: T[] = [];
  const visit = (item: T) => {
    if (seen.has(item.pageId)) {
      return;
    }
    seen.add(item.pageId);
    const parent = item.parentId ? byId.get(item.parentId) : undefined;
    if (parent) {
      visit(parent);
    }
    out.push(item);
  };
  for (const item of [...drafts].sort((a, b) => a.savedAt.localeCompare(b.savedAt))) {
    visit(item);
  }
  return out;
}

export function isMissingPageError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  return /\b404\b/.test(err.message) || err.message.includes("不存在") || err.message.includes("NOT_FOUND");
}

/** 断网、超时和网关暂时不可用可以稍后重试。登录失效和页面不存在不行。 */
export function isRetryableSaveError(err: unknown): boolean {
  if (isMissingPageError(err)) {
    return false;
  }
  if (err instanceof TypeError || (err instanceof Error && err.cause instanceof DOMException && err.cause.name === "TimeoutError")) {
    return true;
  }
  if (!(err instanceof Error) || err.message === "UNAUTHORIZED") {
    return false;
  }
  if (/\b(502|503|504)\b/.test(err.message)) {
    return true;
  }
  return /Failed to fetch|NetworkError|Load failed|ECONN|timeout|超时/i.test(err.message);
}

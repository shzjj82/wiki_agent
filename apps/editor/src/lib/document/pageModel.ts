import type { EditorJsDocument } from "@myblog/shared";
import { t } from "@/i18n";

export type RemoteLink = {
  user: string;
  id: string;
  syncedAt: string;
};

export type EditorPage = {
  id: string;
  title: string;
  parentId: string | null;
  body: EditorJsDocument;
  updatedAt: string;
  /** 挂在团队上的云端文章；本地页没有这个字段 */
  teamId?: string | null;
  remote?: RemoteLink;
};

export type PageNode = Pick<EditorPage, "id" | "title" | "parentId" | "updatedAt" | "teamId">;

export function titleFromBody(body: EditorJsDocument): string {
  for (const block of body.blocks ?? []) {
    if (block.type !== "header") {
      continue;
    }
    const text = String(block.data.text ?? "")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .trim();
    if (text) {
      return text;
    }
  }
  return t("common.untitled");
}

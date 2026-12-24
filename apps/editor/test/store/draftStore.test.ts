import { beforeEach, describe, expect, it } from "vitest";
import type { EditorJsBlock, EditorJsDocument } from "@myblog/shared";
import { chooseDraft, readDraft, readDraftLocal, writeDraftNow, type PageDraft } from "@/store/draftStore";

const p = (id: string, text: string): EditorJsBlock => ({ id, type: "paragraph", data: { text } });
const doc = (...blocks: EditorJsBlock[]): EditorJsDocument => ({ blocks });

function row(pageId: string, text: string, dirty = true): Omit<PageDraft, "key"> {
  const body = doc(p("a", text));
  return {
    user: "user-1",
    pageId,
    title: text,
    parentId: null,
    teamId: null,
    body,
    baseUpdatedAt: "2026-11-30T00:00:00.000Z",
    baseBody: doc(p("a", "base")),
    dirty,
    savedAt: "2026-11-30T00:00:01.000Z",
  };
}

describe("page draft local copy", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("同一页只留一份，后一次编辑盖掉前一次", () => {
    writeDraftNow(row("page-1", "第一版"));
    writeDraftNow({ ...row("page-1", "第二版"), savedAt: "2026-11-30T00:00:02.000Z" });
    const stored = JSON.parse(localStorage.getItem("editor:page-drafts") ?? "{}") as Record<string, PageDraft>;
    expect(Object.keys(stored)).toHaveLength(1);
    expect(readDraftLocal("user-1", "page-1")?.title).toBe("第二版");
  });

  it("写入后是独立副本，改内存里的正文不会改到本机", () => {
    const body = doc(p("a", "原文"));
    writeDraftNow({ ...row("page-1", "原文"), body });
    body.blocks[0]!.data.text = "改掉了";
    expect(String(readDraftLocal("user-1", "page-1")?.body.blocks[0]?.data.text)).toBe("原文");
    expect(String(readDraftLocal("user-1", "page-1")?.baseBody.blocks[0]?.data.text)).toBe("base");
  });

  it("网页和 H5 读得到刚才写下的这一页", async () => {
    writeDraftNow(row("page-1", "离线正文"));
    const found = await readDraft("user-1", "page-1");
    expect(found?.body).toEqual(doc(p("a", "离线正文")));
  });

  it("更早的写入不能盖掉 IndexedDB 里更新的那一份", () => {
    writeDraftNow({ ...row("page-1", "新正文"), savedAt: "2026-11-30T00:00:05.000Z" });
    const kept = writeDraftNow({ ...row("page-1", "旧正文"), savedAt: "2026-11-30T00:00:02.000Z" });
    expect(kept.title).toBe("新正文");
    expect(readDraftLocal("user-1", "page-1")?.title).toBe("新正文");
  });

  it("另一个页签写下的其他页草稿不会被整表盖掉", () => {
    writeDraftNow(row("page-1", "父页面"));
    const other = {
      ...row("page-2", "子页面正文"),
      key: "user-1\u0000page-2",
    };
    const stored = JSON.parse(localStorage.getItem("editor:page-drafts") ?? "{}") as Record<string, PageDraft>;
    stored[other.key] = other;
    localStorage.setItem("editor:page-drafts", JSON.stringify(stored));
    writeDraftNow({ ...row("page-1", "父页面又改了"), savedAt: "2026-11-30T00:00:03.000Z" });
    expect(readDraftLocal("user-1", "page-2")?.title).toBe("子页面正文");
    expect(readDraftLocal("user-1", "page-1")?.title).toBe("父页面又改了");
  });

  it("正文一样时留服务器更新时间更新的那份", () => {
    const body = doc(p("a", "同一份"));
    const older = { ...row("page-1", "同一份"), body, baseBody: body, baseUpdatedAt: "2026-11-30T00:00:01.000Z", savedAt: "2026-11-30T00:00:09.000Z", dirty: true };
    const newer = { ...row("page-1", "同一份"), body, baseBody: body, baseUpdatedAt: "2026-11-30T00:00:08.000Z", savedAt: "2026-11-30T00:00:08.000Z", dirty: false };
    const chosen = chooseDraft({ ...older, key: "user-1\u0000page-1" }, { ...newer, key: "user-1\u0000page-1" });
    expect(chosen?.baseUpdatedAt).toBe("2026-11-30T00:00:08.000Z");
    expect(chosen?.dirty).toBe(false);
  });
});

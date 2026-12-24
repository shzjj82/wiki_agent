import { describe, expect, it } from "vitest";
import type { EditorJsBlock, EditorJsDocument } from "@myblog/shared";
import { isRetryableSaveError, orderDrafts, planDraftSync } from "@/lib/document/syncDraft";

const p = (id: string, text: string): EditorJsBlock => ({ id, type: "paragraph", data: { text } });
const doc = (...blocks: EditorJsBlock[]): EditorJsDocument => ({ blocks });
const texts = (value: EditorJsDocument) => value.blocks.map((block) => String(block.data.text));

describe("planDraftSync", () => {
  const base = doc(p("a", "A"), p("b", "B"));

  it("正文已经和服务器一样时不再提交", () => {
    const plan = planDraftSync({
      baseBody: base,
      localBody: doc(p("a", "A1"), p("b", "B")),
      latestBody: doc(p("a", "A1"), p("b", "B")),
      personal: true,
    });
    expect(plan.kind).toBe("unchanged");
  });

  it("服务器相对基准没变时提交本机正文", () => {
    const local = doc(p("a", "A1"), p("b", "B"));
    const plan = planDraftSync({ baseBody: base, localBody: local, latestBody: base, personal: true });
    expect(plan).toEqual({ kind: "upload", body: local });
  });

  it("两边改不同的块时自动合并", () => {
    const plan = planDraftSync({
      baseBody: base,
      localBody: doc(p("a", "A1"), p("b", "B")),
      latestBody: doc(p("a", "A"), p("b", "B2")),
      personal: true,
    });
    expect(plan.kind).toBe("upload");
    if (plan.kind === "upload") {
      expect(texts(plan.body)).toEqual(["A1", "B2"]);
    }
  });

  it("个人文章同一块冲突时留本机，其它块仍然合并", () => {
    const plan = planDraftSync({
      baseBody: base,
      localBody: doc(p("a", "mine"), p("b", "B")),
      latestBody: doc(p("a", "theirs"), p("b", "B2")),
      personal: true,
    });
    expect(plan.kind).toBe("upload");
    if (plan.kind === "upload") {
      expect(texts(plan.body)).toEqual(["mine", "B2"]);
    }
  });

  it("别处给父页面加了子页面链接时，旧稿保存要把链接合回来", () => {
    const link = { id: "child", type: "pageLink", data: { pageId: "child-1", title: "子页面" } };
    const plan = planDraftSync({
      baseBody: base,
      localBody: doc(p("a", "A1"), p("b", "B")),
      latestBody: { blocks: [...base.blocks, link] },
      personal: true,
    });
    expect(plan.kind).toBe("upload");
    if (plan.kind === "upload") {
      expect(plan.body.blocks.map((block) => block.id)).toEqual(["a", "b", "child"]);
      expect(texts({ blocks: plan.body.blocks.filter((block) => block.type === "paragraph") })).toEqual(["A1", "B"]);
    }
  });

  it("团队文章同一块冲突时交回界面", () => {
    const plan = planDraftSync({
      baseBody: base,
      localBody: doc(p("a", "mine"), p("b", "B")),
      latestBody: doc(p("a", "theirs"), p("b", "B")),
      personal: false,
    });
    expect(plan.kind).toBe("conflict");
    if (plan.kind === "conflict") {
      expect(plan.result.conflicts).toHaveLength(1);
      expect(texts(plan.result.build({}, "ours"))).toEqual(["mine", "B"]);
    }
  });
});

describe("orderDrafts", () => {
  it("父页面排在子页面前面", () => {
    const ordered = orderDrafts([
      { pageId: "child", parentId: "parent", savedAt: "2020-01-01T00:00:00.000Z" },
      { pageId: "parent", parentId: null, savedAt: "2020-01-02T00:00:00.000Z" },
    ]);
    expect(ordered.map((item) => item.pageId)).toEqual(["parent", "child"]);
  });
});

describe("isRetryableSaveError", () => {
  it("把断网和网关不可用留到稍后，登录失效和找不到页面不重试", () => {
    expect(isRetryableSaveError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isRetryableSaveError(new Error("Request failed (503)"))).toBe(true);
    expect(isRetryableSaveError(new Error("UNAUTHORIZED"))).toBe(false);
    expect(isRetryableSaveError(new Error("Request failed (404)"))).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import type { EditorJsDocument } from "@myblog/shared";
import { equivalentDocument, unchangedDocument } from "@/lib/document/equivalent";

const doc = (type: string, data: Record<string, unknown>, id = "a"): EditorJsDocument => ({
  blocks: [{ id, type, data }],
});

describe("equivalentDocument", () => {
  it("空标题被浏览器写成 br 时视为没改", () => {
    const stored = doc("header", { text: "", level: 1 });
    const opened = doc("header", { text: "<br>", level: 1 });
    expect(equivalentDocument(opened, stored)).toBe(true);
  });

  it("正文文字变了不算相同", () => {
    expect(equivalentDocument(doc("paragraph", { text: "后" }), doc("paragraph", { text: "前" }))).toBe(false);
  });

  it("只改子页面块标题不算修改", () => {
    const stored = doc("pageLink", { pageId: "p", slug: "p", title: "旧" });
    const opened = doc("pageLink", { pageId: "p", slug: "p", title: "新" });
    expect(equivalentDocument(opened, stored)).toBe(true);
  });

  it("两份编辑器结果之间，待办 id 从有到无不算同一份", () => {
    const stored = doc("todo", { notify: false, listId: "list", ids: ["t1", "t2"] });
    const opened = doc("todo", { notify: false, listId: "list", ids: [] });
    expect(equivalentDocument(opened, stored)).toBe(false);
  });

  it("聚焦后再保存，空标题来回变成 br 仍是同一份", () => {
    const focused = doc("header", { text: "<br>", level: 1 });
    const blurred = doc("header", { text: "", level: 1 });
    expect(equivalentDocument(blurred, focused)).toBe(true);
  });

  it("用户删掉一条待办后 id 变少，要能保存", () => {
    const stored = doc("todo", { notify: false, listId: "list", ids: ["t1", "t2"] });
    const opened = doc("todo", { notify: false, listId: "list", ids: ["t2"] });
    expect(equivalentDocument(opened, stored)).toBe(false);
  });
});

describe("unchangedDocument", () => {
  it("离开时的正文和聚焦时记下的正文一样，就不保存", () => {
    const server = doc("header", { text: "", level: 1 });
    const focused = doc("header", { text: "<br>", level: 1 });
    const blurred = doc("header", { text: "", level: 1 });
    expect(unchangedDocument(focused, blurred, server)).toBe(true);
  });

  it("还没记下聚焦正文时，空的待办 id 不对着服务器删掉", () => {
    const server = doc("todo", { notify: false, listId: "list", ids: ["t1", "t2"] });
    const loading = doc("todo", { notify: false, listId: "list", ids: [] });
    expect(unchangedDocument(null, loading, server)).toBe(true);
  });

  it("待办列表稍后才填上 id，仍然算没改", () => {
    const server = doc("todo", { notify: false, listId: "list", ids: ["t1", "t2"] });
    const focused = doc("todo", { notify: false, listId: "list", ids: [] });
    const loaded = doc("todo", { notify: false, listId: "list", ids: ["t1", "t2"] });
    expect(unchangedDocument(focused, loaded, server)).toBe(true);
  });

  it("聚焦之后少了一条待办，要保存", () => {
    const server = doc("todo", { notify: false, listId: "list", ids: ["t1", "t2"] });
    const focused = doc("todo", { notify: false, listId: "list", ids: ["t1", "t2"] });
    const removed = doc("todo", { notify: false, listId: "list", ids: ["t2"] });
    expect(unchangedDocument(focused, removed, server)).toBe(false);
  });

  it("聚焦之后改了字，要保存", () => {
    const server = doc("paragraph", { text: "前" });
    const focused = doc("paragraph", { text: "前" });
    const typed = doc("paragraph", { text: "后" });
    expect(unchangedDocument(focused, typed, server)).toBe(false);
  });
});

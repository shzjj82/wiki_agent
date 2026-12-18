import { act, createElement } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { CommentSidebar } from "@/components/editor/block-editor/comments/commentRail";
import { applyComment, backfillCommentTimes, commentRecords, deleteCommentRecord, removeComment, updateCommentRecord } from "@/components/editor/block-editor/comments/commentMark";
import { closeCommentSidebar, commitComment, openCommentSidebar } from "@/components/editor/block-editor/comments/commentPanel";
import { htmlToBlocks } from "@/lib/document/htmlToBlocks";

function paragraph(text: string) {
  const host = document.createElement("div");
  host.setAttribute("contenteditable", "true");
  host.textContent = text;
  document.body.append(host);
  return host;
}

function rangeOf(node: Text, start: number, end: number) {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  return range;
}

let root: Root | null = null;

afterEach(() => {
  closeCommentSidebar();
  root?.unmount();
  root = null;
  document.body.replaceChildren();
});

function mountedPage(text: string) {
  const rail = document.createElement("div");
  const scroller = document.createElement("div");
  scroller.className = "ws-scrollbar";
  const host = paragraph(text);
  scroller.append(host);
  rail.append(scroller);
  document.body.append(rail);
  const mount = document.createElement("div");
  document.body.append(mount);
  root = createRoot(mount);
  act(() => {
    root?.render(createElement(CommentSidebar, { holder: host, readOnly: false }));
  });
  return host;
}

describe("划词评论", () => {
  it("同一个词可以有多条，编辑不改发布时间", () => {
    const host = paragraph("写在本机，登录后再同步。");
    const text = host.firstChild as Text;
    const start = text.data.indexOf("本机");
    const mark = applyComment(rangeOf(text, start, start + 2), "先写的", 1_000);
    const inner = mark?.firstChild as Text;
    applyComment(rangeOf(inner, 0, inner.data.length), "后写的", 3_000);
    const before = commentRecords(mark!);
    expect(before.map((item) => item.text)).toEqual(["先写的", "后写的"]);
    expect(before.map((item) => item.createdAt)).toEqual([1_000, 3_000]);

    updateCommentRecord(mark!, before[0]!.id, "改过的第一条");
    const after = commentRecords(mark!);
    expect(after.map((item) => item.text)).toEqual(["改过的第一条", "后写的"]);
    expect(after.map((item) => item.createdAt)).toEqual([1_000, 3_000]);
    expect(mark?.textContent).toBe("本机");
  });

  it("附件跟这条评论一起保存，编辑不改时间", () => {
    const host = paragraph("写在本机，登录后再同步。");
    const text = host.firstChild as Text;
    const start = text.data.indexOf("本机");
    const file = { id: "a1", kind: "image" as const, name: "图.png", url: "data:image/png;base64,aGVsbG8=" };
    const mark = applyComment(rangeOf(text, start, start + 2), "", 1_000, [file]);
    const [record] = commentRecords(mark!);
    expect(record?.text).toBe("");
    expect(record?.attachments).toEqual([file]);
    expect(record?.createdAt).toBe(1_000);

    updateCommentRecord(mark!, record!.id, "补一句", [file]);
    const after = commentRecords(mark!);
    expect(after[0]?.text).toBe("补一句");
    expect(after[0]?.createdAt).toBe(1_000);
    expect(after[0]?.attachments?.[0]?.name).toBe("图.png");
    expect(host.innerHTML).toContain("data:image/png;base64,aGVsbG8=");
  });

  it("删除只去掉那一条，最后一条删掉后词还在", () => {
    const host = paragraph("写在本机，登录后再同步。");
    const text = host.firstChild as Text;
    const start = text.data.indexOf("本机");
    const mark = applyComment(rangeOf(text, start, start + 2), "先写的", 1_000);
    const inner = mark?.firstChild as Text;
    applyComment(rangeOf(inner, 0, inner.data.length), "后写的", 2_000);
    const [first] = commentRecords(mark!);
    deleteCommentRecord(mark!, first!.id);
    expect(commentRecords(mark!).map((item) => item.text)).toEqual(["后写的"]);
    expect(host.textContent).toBe("写在本机，登录后再同步。");

    deleteCommentRecord(mark!, commentRecords(mark!)[0]!.id);
    removeComment(mark!);
    expect(host.querySelector("mark")).toBeNull();
    expect(host.textContent).toBe("写在本机，登录后再同步。");
  });

  it("没有发布时间的旧评论会补上一次，之后不再变", () => {
    const host = paragraph("笔记");
    const mark = document.createElement("mark");
    mark.className = "cdx-comment";
    mark.setAttribute("data-comment", "123444");
    mark.textContent = "笔记";
    host.replaceChildren(mark);
    expect(backfillCommentTimes(mark)).toBe(true);
    const [record] = commentRecords(mark);
    expect(record?.createdAt).toBeGreaterThan(0);
    expect(backfillCommentTimes(mark)).toBe(false);
    updateCommentRecord(mark, record!.id, "改过");
    expect(commentRecords(mark)[0]?.createdAt).toBe(record?.createdAt);
  });

  it("空评论和过长的选区不会包起来", () => {
    const host = paragraph("短词和一段很长的说明文字".repeat(8));
    const text = host.firstChild as Text;
    expect(applyComment(rangeOf(text, 0, 2), "  ")).toBeNull();
    expect(applyComment(rangeOf(text, 0, text.data.length), "太长")).toBeNull();
    expect(host.querySelector("mark")).toBeNull();
  });

  it("从底部输入发布后，粘贴仍带着这条评论", () => {
    const host = mountedPage("页面结构");
    const text = host.firstChild as Text;
    const target = {
      quote: "页面",
      readOnly: false,
      mark: null,
      range: rangeOf(text, 0, 2),
    };
    act(() => openCommentSidebar(target));
    const sidebar = document.querySelector(".comment-sidebar");
    expect(sidebar?.querySelector("textarea")).not.toBeNull();
    expect(sidebar?.querySelector("form")).not.toBeNull();
    expect(sidebar?.textContent).not.toContain("页面");
    const kept = commitComment(target, "这里是目录");
    expect(kept?.textContent).toBe("页面");
    expect(commentRecords(kept!).map((item) => item.text)).toEqual(["这里是目录"]);

    const pasted = htmlToBlocks(`<p>${host.innerHTML}</p>`);
    expect(String(pasted[0]?.data.text)).toContain("这里是目录");
    expect(String(pasted[0]?.data.text)).toContain("页面");
  });

  it("只读时能看评论，底部没有输入框", () => {
    const host = paragraph("同步");
    const text = host.firstChild as Text;
    const mark = applyComment(rangeOf(text, 0, 2), "登录之后", 1_700_000_000_000);
    const rail = document.createElement("div");
    const scroller = document.createElement("div");
    scroller.className = "ws-scrollbar";
    scroller.append(host);
    rail.append(scroller);
    document.body.append(rail);
    const mount = document.createElement("div");
    document.body.append(mount);
    root = createRoot(mount);
    act(() => {
      root?.render(createElement(CommentSidebar, { holder: host, readOnly: true }));
      openCommentSidebar({ quote: "同步", readOnly: true, mark, range: null });
    });
    expect(document.querySelector(".comment-sidebar")?.textContent).toContain("登录之后");
    expect(document.querySelector(".comment-sidebar textarea")).toBeNull();
    expect(document.querySelector(".comment-sidebar time")?.textContent).toMatch(/年前|years ago/);
  });
});

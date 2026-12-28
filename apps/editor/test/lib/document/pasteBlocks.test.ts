import { describe, expect, it } from "vitest";
import { blocksFromPaste, isLargePaste, looksLikeMarkdown } from "@/lib/document/pasteBlocks";
import { htmlToBlocks } from "@/lib/document/htmlToBlocks";
import { chunkCount, INSERT_CHUNK } from "@/lib/document/insertChunks";
import { acceptsEditorChange, isCurrentOpen } from "@/lib/document/editorChange";

describe("large paste", () => {
  it("treats long text as a large paste", () => {
    expect(isLargePaste("短文")).toBe(false);
    expect(isLargePaste("a".repeat(8000))).toBe(true);
    expect(isLargePaste(Array.from({ length: 80 }, (_, i) => `行${i}`).join("\n"))).toBe(true);
  });

  it("recognizes markdown headings and lists", () => {
    expect(looksLikeMarkdown("# 标题\n\n正文")).toBe(true);
    expect(looksLikeMarkdown("- 一项\n- 二项")).toBe(true);
    expect(looksLikeMarkdown("只是一段普通说明")).toBe(false);
  });

  it("does not keep the editor selection highlight as a real background", () => {
    const blocks = htmlToBlocks('<p><span style="background-color:#a8d6ff">选中</span><span style="background-color:#fbf3db">底色</span></p>');
    expect(blocks[0]?.data).toMatchObject({ text: '选中<span class="cdx-color" style="background-color:#fbf3db">底色</span>' });
  });

  it("turns long markdown into headings and lists", () => {
    const source = ["# 很长的文档", "", "- 第一项", "- 第二项", "", "正文"].join("\n");
    const blocks = blocksFromPaste(source, true);
    expect(blocks.map((block) => block.type)).toEqual(["header", "list", "paragraph"]);
  });

  it("keeps plain text as paragraphs", () => {
    const blocks = blocksFromPaste("第一段\n\n第二段", false);
    expect(blocks).toEqual([
      { type: "paragraph", data: { text: "第一段" } },
      { type: "paragraph", data: { text: "第二段" } },
    ]);
  });
});

describe("chunked insert", () => {
  it("counts how many batches a long document needs", () => {
    expect(chunkCount(0)).toBe(0);
    expect(chunkCount(INSERT_CHUNK)).toBe(1);
    expect(chunkCount(INSERT_CHUNK + 1)).toBe(2);
    expect(chunkCount(200, 40)).toBe(5);
  });
});

describe("page switch guards", () => {
  it("ignores editor changes from another page", () => {
    expect(acceptsEditorChange("page-b", "page-a")).toBe(false);
    expect(acceptsEditorChange("page-b", "page-b")).toBe(true);
    expect(acceptsEditorChange("page-b")).toBe(true);
  });

  it("drops a stale open request", () => {
    expect(isCurrentOpen(1, 2)).toBe(false);
    expect(isCurrentOpen(2, 2)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { htmlToBlocks } from "@/lib/document/htmlToBlocks";
import { markdownToEditorBlocks } from "@/lib/document/markdown";
import { renderChatMarkdown } from "@/lib/ai/markdown";
import { blocksFromPaste } from "@/lib/document/pasteBlocks";
import { documentToMarkdown } from "@/lib/document/toMarkdown";
import { blocksToToggleHtml } from "@/lib/document/toggleHtml";

const SOURCE = `<details>
<summary>设置调度参数并查询已有定义</summary>

没有正确的解析
</details>`;

describe("details / summary parse", () => {
  it("turns markdown details into a toggle block", () => {
    const blocks = markdownToEditorBlocks(SOURCE);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      type: "toggle",
      data: {
        summary: "设置调度参数并查询已有定义",
        open: false,
      },
    });
    expect(blocks[0]?.data.blocks).toEqual([{ type: "paragraph", data: { text: "没有正确的解析" } }]);
    expect(JSON.stringify(blocks)).not.toContain("&lt;details");
    expect(JSON.stringify(blocks)).not.toContain("<details>");
  });

  it("turns pasted html details into a toggle block", () => {
    const blocks = htmlToBlocks(SOURCE);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.type).toBe("toggle");
    expect(blocks[0]?.data).toMatchObject({
      summary: "设置调度参数并查询已有定义",
      open: false,
    });
    expect(blocks[0]?.data.blocks).toEqual([{ type: "paragraph", data: { text: "没有正确的解析" } }]);
  });

  it("renders chat markdown as a real details element", () => {
    const html = renderChatMarkdown(SOURCE);
    expect(html).toContain("<details");
    expect(html).toContain("<summary>设置调度参数并查询已有定义</summary>");
    expect(html).toContain("没有正确的解析");
    expect(html).not.toContain("&lt;details");
  });

  it("parses plain-text paste of details source", () => {
    const blocks = blocksFromPaste(SOURCE, false);
    expect(blocks[0]?.type).toBe("toggle");
    expect(String(blocks[0]?.data.summary)).toContain("设置调度参数并查询已有定义");
  });

  it("keeps markdown lists inside details", () => {
    const blocks = markdownToEditorBlocks(`<details open>
<summary>步骤</summary>

- 一项
- 二项
</details>`);
    expect(blocks[0]?.data.open).toBe(true);
    expect(blocks[0]?.data.blocks).toMatchObject([{ type: "list" }]);
  });

  it("round-trips a toggle block through markdown and html", () => {
    const blocks = markdownToEditorBlocks(SOURCE);
    const markdown = documentToMarkdown({ blocks });
    expect(markdown).toContain("<details>");
    expect(markdown).toContain("<summary>设置调度参数并查询已有定义</summary>");
    expect(markdown).toContain("没有正确的解析");
    const html = blocksToToggleHtml(blocks[0]?.data.blocks as never);
    expect(htmlToBlocks(html)[0]).toMatchObject({ type: "paragraph", data: { text: "没有正确的解析" } });
  });
});

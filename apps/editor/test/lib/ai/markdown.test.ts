import { describe, expect, it } from "vitest";
import { markdownToEditorBlocks, renderChatMarkdown } from "@/lib/ai/markdown";

describe("chat markdown links", () => {
  it("keeps underscores inside a web address", () => {
    const html = renderChatMarkdown(
      "[企业主体要准备什么](https://www.sohu.com/a/1103960845_122704291)",
    );
    expect(html).toContain('href="https://www.sohu.com/a/1103960845_122704291"');
    expect(html).not.toContain("<em>122704291");
  });

  it("hides an unfinished address while the reply is still arriving", () => {
    const partial = "详见[企业主体要准备什么](https://www.sohu.com/a/1103960845_12270";
    const html = renderChatMarkdown(partial, true);
    expect(html).toContain("企业主体要准备什么");
    expect(html).not.toContain("sohu.com");
    expect(html).not.toContain("<em>");
  });

  it("keeps a finished link and hides only a bare address that is still growing", () => {
    const linked = renderChatMarkdown("看 [说明](https://example.com/docs) 后续", true);
    expect(linked).toContain('href="https://example.com/docs"');
    expect(renderChatMarkdown("看 https://example.com/docs/a", true)).not.toContain("example.com");
    expect(renderChatMarkdown("看 https://example.com/docs/a。", true)).toContain("example.com");
    expect(renderChatMarkdown("看 https://example.com/docs/a")).toContain("example.com");
  });
});

describe("markdown import", () => {
  it("turns headings deeper than level 3 into a third-level heading", () => {
    const blocks = markdownToEditorBlocks("#### A. 基础信息\n\n正文");
    expect(blocks[0]).toMatchObject({ type: "header", data: { text: "A. 基础信息", level: 3 } });
    expect(JSON.stringify(blocks)).not.toContain("####");
  });

  it("keeps a nested list inside its parent item and continues the numbering", () => {
    const source = [
      "1. 进入患者档案",
      "2. 新建复诊记录",
      "3. 录入本次症状",
      "4. AI自动对比上次记录，提取：",
      "   - 好转项；",
      "   - 加重项；",
      "5. 医生确认本次辨证",
    ].join("\n");
    const blocks = markdownToEditorBlocks(source);
    expect(blocks).toHaveLength(1);
    const items = (blocks[0]?.data.items ?? []) as { content: string; items: { content: string }[] }[];
    expect(items).toHaveLength(5);
    expect(items[3]?.items.map((item) => item.content)).toEqual(["好转项；", "加重项；"]);
    expect(items[4]?.content).toBe("医生确认本次辨证");
  });

  it("keeps a quoted line as a quote block", () => {
    const blocks = markdownToEditorBlocks("> **期初情况 → 经过X次治疗 → 末期/结案情况**");
    expect(blocks[0]?.type).toBe("quote");
    expect(String(blocks[0]?.data.text)).toContain("<strong>期初情况");
    expect(String(blocks[0]?.data.text)).not.toContain("<b>");
  });

  it("turns a mindmap fence into a mind map block", () => {
    const blocks = markdownToEditorBlocks("```mindmap\n产品\n- 设计\n  - 交互\n```");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.type).toBe("mindmap");
    const root = blocks[0]?.data.nodeData as { topic?: string; children?: { topic?: string; children?: { topic?: string }[] }[] };
    expect(root.topic).toBe("产品");
    expect(root.children?.[0]?.topic).toBe("设计");
    expect(root.children?.[0]?.children?.[0]?.topic).toBe("交互");
  });
});

import { describe, expect, it } from "vitest";
import type { EditorJsDocument } from "@myblog/shared";
import { documentToMarkdown, inlineToMarkdown } from "@/lib/document/toMarkdown";

describe("inlineToMarkdown", () => {
  it("keeps plain text", () => {
    expect(inlineToMarkdown("hello")).toBe("hello");
  });

  it("converts bold italic strike and links", () => {
    expect(inlineToMarkdown('<b>粗</b>和<i>斜</i>')).toBe("**粗**和*斜*");
    expect(inlineToMarkdown('<s>删</s>')).toBe("~~删~~");
    expect(inlineToMarkdown('<a href="https://example.com">站</a>')).toBe("[站](https://example.com)");
  });
});

describe("documentToMarkdown", () => {
  it("renders headings paragraphs lists code and tables", () => {
    const doc: EditorJsDocument = {
      time: 1,
      version: "2.30.7",
      blocks: [
        { type: "header", data: { text: "标题", level: 1 } },
        { type: "paragraph", data: { text: "一段 <b>正文</b>" } },
        {
          type: "list",
          data: {
            style: "unordered",
            items: [{ content: "甲" }, { content: "乙" }],
          },
        },
        {
          type: "list",
          data: {
            style: "ordered",
            items: [{ content: "一" }, { content: "二" }],
          },
        },
        { type: "code", data: { code: "const a = 1;\n", language: "javascript" } },
        {
          type: "table",
          data: {
            withHeadings: true,
            content: [
              ["名", "值"],
              ["A", "1"],
            ],
          },
        },
        { type: "delimiter", data: {} },
        { type: "quote", data: { text: "引用句", caption: "出处" } },
      ],
    };
    expect(documentToMarkdown(doc)).toBe(
      [
        "# 标题",
        "",
        "一段 **正文**",
        "",
        "- 甲",
        "- 乙",
        "",
        "1. 一",
        "2. 二",
        "",
        "```javascript",
        "const a = 1;",
        "```",
        "",
        "| 名 | 值 |",
        "| --- | --- |",
        "| A | 1 |",
        "",
        "---",
        "",
        "> 引用句",
        ">",
        "> — 出处",
        "",
      ].join("\n"),
    );
  });

  it("renders checklist and todo items", () => {
    const doc: EditorJsDocument = {
      blocks: [
        {
          type: "list",
          data: {
            style: "checklist",
            items: [
              { content: "待办", meta: { checked: false } },
              { content: "完成", meta: { checked: true } },
            ],
          },
        },
        {
          type: "todo",
          data: {
            items: [
              { text: "任务", status: "open" },
              { text: "已做", status: "done" },
            ],
          },
        },
      ],
    };
    expect(documentToMarkdown(doc)).toBe(
      ["- [ ] 待办", "- [x] 完成", "", "- [ ] 任务", "- [x] 已做", ""].join("\n"),
    );
  });
});

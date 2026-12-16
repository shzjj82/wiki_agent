import { describe, expect, it } from "vitest";
import { detailToThread } from "@/lib/ai/wikiChatHistory";

describe("detailToThread", () => {
  it("restores uploaded image attachments from a conversation", () => {
    const thread = detailToThread({
      id: "c1",
      title: "看图",
      preview: "这是发票",
      updatedAt: 1,
      messages: [
        {
          id: "m1",
          role: "user",
          content: "这是什么",
          attachments: [{ id: "img", kind: "image", name: "a.png", url: "https://cdn.example/a.png" }],
        },
        { id: "m2", role: "assistant", content: "这是发票" },
      ],
    });
    expect(thread.bubbles[0]?.attachments).toEqual([
      { id: "img", kind: "image", name: "a.png", url: "https://cdn.example/a.png" },
    ]);
  });

  it("restores uploaded files as attachments instead of dumped text", () => {
    const thread = detailToThread({
      id: "c2",
      title: "上传的文件 《月报.xlsx》 姓名 金额",
      preview: "上传的文件",
      updatedAt: 1,
      messages: [
        {
          id: "m1",
          role: "user",
          content: "上传的文件\n《月报.xlsx》\n姓名\t金额\n张三\t12\n\n问题\n这份表里有谁",
          attachments: [{ id: "file", kind: "text", name: "月报.xlsx", text: "姓名\t金额\n张三\t12", url: "https://cdn.example/a.xlsx" }],
        },
        { id: "m2", role: "assistant", content: "张三" },
      ],
    });
    expect(thread.title).toBe("月报.xlsx");
    expect(thread.bubbles[0]?.content).toBe("这份表里有谁");
    expect(thread.bubbles[0]?.attachments).toEqual([
      { id: "file", kind: "text", name: "月报.xlsx", text: "姓名\t金额\n张三\t12", url: "https://cdn.example/a.xlsx" },
    ]);
  });

  it("rebuilds file chips from stored content when attachments are missing", () => {
    const thread = detailToThread({
      id: "c3",
      title: "新对话",
      preview: "",
      updatedAt: 1,
      messages: [
        {
          id: "m1",
          role: "user",
          content: "上传的文件\n《说明.docx》\n第一段\n\n问题\n总结一下",
        },
      ],
    });
    expect(thread.bubbles[0]?.content).toBe("总结一下");
    expect(thread.bubbles[0]?.attachments?.[0]).toEqual(expect.objectContaining({ kind: "text", name: "说明.docx", text: "第一段" }));
  });
});

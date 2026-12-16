import { describe, expect, it } from "vitest";
import { mapConversationMessages } from "@/lib/ai/client";

describe("mapConversationMessages", () => {
  it("keeps image attachments from conversation history", () => {
    const messages = mapConversationMessages({
      messages: [
        {
          id: "m1",
          role: "user",
          content: "这是什么",
          attachments: [
            { kind: "image", name: "a.png", url: "https://cdn.example/a.png" },
            { kind: "image", name: "local.png", url: "blob:local" },
          ],
        },
        { id: "m2", role: "assistant", content: "发票" },
      ],
    });
    expect(messages[0]?.attachments).toEqual([
      expect.objectContaining({ kind: "image", name: "a.png", url: "https://cdn.example/a.png" }),
    ]);
  });

  it("keeps an image-only message even when content is empty", () => {
    const messages = mapConversationMessages([
      {
        id: "m1",
        role: "user",
        content: "",
        attachments: [{ kind: "image", name: "a.png", url: "https://cdn.example/a.png" }],
      },
    ]);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.attachments?.[0]).toEqual(
      expect.objectContaining({ kind: "image", url: "https://cdn.example/a.png" }),
    );
  });

  it("keeps uploaded text files from conversation history", () => {
    const messages = mapConversationMessages({
      messages: [
        {
          id: "m1",
          role: "user",
          content: "上传的文件\n《月报.xlsx》\n表格\n\n问题\n看一下",
          attachments: [{ kind: "text", name: "月报.xlsx", text: "表格" }],
        },
      ],
    });
    expect(messages[0]?.attachments).toEqual([
      expect.objectContaining({ kind: "text", name: "月报.xlsx", text: "表格" }),
    ]);
  });
});

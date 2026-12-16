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
});

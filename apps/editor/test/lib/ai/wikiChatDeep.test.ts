import { describe, expect, it } from "vitest";
import { detailToThread } from "@/lib/ai/wikiChatHistory";
import { mapConversationMessages } from "@/lib/ai/client";

describe("deep chat history", () => {
  it("restores reasoning and step summaries without tool payloads", () => {
    const messages = mapConversationMessages({
      messages: [
        { id: "u1", role: "user", content: "发布流程是什么" },
        {
          id: "a1",
          role: "assistant",
          content: "先打包。",
          reasoning: "先搜发布",
          steps: [{ id: "c1", tool: "search_articles", label: "发布", status: "done" }],
        },
      ],
    });
    expect(messages[1]).toMatchObject({
      reasoning: "先搜发布",
      steps: [{ id: "c1", tool: "search_articles", label: "发布", status: "done" }],
    });
    const thread = detailToThread({
      id: "c1",
      title: "发布",
      preview: "先打包。",
      updatedAt: 1,
      messages,
    });
    expect(thread.bubbles[1]?.reasoning).toBe("先搜发布");
    expect(thread.bubbles[1]?.steps?.[0]?.tool).toBe("search_articles");
  });

  it("drops incomplete step rows", () => {
    const messages = mapConversationMessages({
      messages: [
        {
          id: "a1",
          role: "assistant",
          content: "好",
          steps: [{ id: "c1", tool: "search_articles" }, { tool: "read_article", status: "done" }],
        },
      ],
    });
    expect(messages[0]?.steps).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import { storedChatAttachments, withRemoteImageUrls } from "@/lib/ai/chat";

describe("storedChatAttachments", () => {
  it("keeps uploaded image urls and drops local previews", () => {
    expect(
      storedChatAttachments([
        { kind: "image", name: "a.png", url: "https://cdn.example/a.png" },
        { kind: "image", name: "b.png", url: "blob:local" },
        { kind: "text", name: "note.md", text: "草稿" },
      ]),
    ).toEqual([
      expect.objectContaining({ kind: "image", name: "a.png", url: "https://cdn.example/a.png" }),
      expect.objectContaining({ kind: "text", name: "note.md", text: "草稿" }),
    ]);
  });
});

describe("withRemoteImageUrls", () => {
  it("replaces blob previews with the uploaded file urls", () => {
    const next = withRemoteImageUrls(
      [
        { id: "1", kind: "image", name: "a.png", url: "blob:local" },
        { id: "2", kind: "text", name: "note.md", text: "草稿" },
      ],
      [
        { kind: "image", name: "a.png", url: "https://cdn.example/a.png" },
        { kind: "text", name: "note.md", text: "草稿" },
      ],
    );
    expect(next).toEqual([
      { id: "1", kind: "image", name: "a.png", url: "https://cdn.example/a.png" },
      { id: "2", kind: "text", name: "note.md", text: "草稿" },
    ]);
  });
});

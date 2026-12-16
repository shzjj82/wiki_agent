import { describe, expect, it } from "vitest";
import { downloadTextAttachment, isSafePreviewUrl, storedChatAttachments, withRemoteImageUrls } from "@/lib/ai/chat";

describe("storedChatAttachments", () => {
  it("keeps uploaded image urls and drops local previews", () => {
    expect(
      storedChatAttachments([
        { kind: "image", name: "a.png", url: "https://cdn.example/a.png" },
        { kind: "image", name: "b.png", url: "blob:local" },
        { kind: "text", name: "note.md", text: "草稿", url: "https://cdn.example/note.md" },
        { kind: "text", name: "local.md", text: "草稿", url: "blob:local" },
      ]),
    ).toEqual([
      expect.objectContaining({ kind: "image", name: "a.png", url: "https://cdn.example/a.png" }),
      expect.objectContaining({ kind: "text", name: "note.md", text: "草稿", url: "https://cdn.example/note.md" }),
      expect.objectContaining({ kind: "text", name: "local.md", text: "草稿" }),
    ]);
    expect(storedChatAttachments([{ kind: "text", name: "local.md", text: "草稿", url: "blob:local" }])[0]).not.toHaveProperty("url");
    expect(storedChatAttachments([{ kind: "text", name: "内网.xlsx", text: "表", url: "https://192.168.1.8/a.xlsx" }])[0]).not.toHaveProperty("url");
  });
});

describe("isSafePreviewUrl", () => {
  it("allows public https files and rejects private hosts", () => {
    expect(isSafePreviewUrl("https://cdn.example/a.xlsx")).toBe(true);
    expect(isSafePreviewUrl("https://127.0.0.1/a.xlsx")).toBe(false);
    expect(isSafePreviewUrl("http://cdn.example/a.xlsx")).toBe(false);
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
        { kind: "text", name: "note.md", text: "草稿", url: "https://cdn.example/note.md" },
      ],
    );
    expect(next).toEqual([
      { id: "1", kind: "image", name: "a.png", url: "https://cdn.example/a.png" },
      { id: "2", kind: "text", name: "note.md", text: "草稿", url: "https://cdn.example/note.md" },
    ]);
  });

  it("does not stamp a later file url onto an unpublished empty attachment", () => {
    const next = withRemoteImageUrls(
      [
        { id: "1", kind: "text", name: "empty.md", text: "" },
        { id: "2", kind: "text", name: "月报.xlsx", text: "表格" },
      ],
      [{ kind: "text", name: "月报.xlsx", text: "表格", url: "https://cdn.example/a.xlsx" }],
    );
    expect(next).toEqual([
      { id: "1", kind: "text", name: "empty.md", text: "" },
      { id: "2", kind: "text", name: "月报.xlsx", text: "表格", url: "https://cdn.example/a.xlsx" },
    ]);
  });
});

describe("downloadTextAttachment", () => {
  it("downloads extracted office text with a txt suffix", () => {
    const clicks: string[] = [];
    const original = document.createElement.bind(document);
    document.createElement = ((tag: string) => {
      const node = original(tag);
      if (tag === "a") {
        Object.defineProperty(node, "click", {
          value: () => {
            clicks.push((node as HTMLAnchorElement).download);
          },
        });
      }
      return node;
    }) as typeof document.createElement;
    downloadTextAttachment({ id: "1", kind: "text", name: "月报.xlsx", text: "表格" });
    document.createElement = original;
    expect(clicks).toEqual(["月报.xlsx.txt"]);
  });
});

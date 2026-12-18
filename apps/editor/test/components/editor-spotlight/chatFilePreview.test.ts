import { afterEach, describe, expect, it } from "vitest";
import { imagePreviewOpen } from "@/components/editor/block-editor/tools/image/dom";
import { closeChatFilePreview, openChatAttachmentPreview } from "@/components/agents/chat/chatFilePreview";

afterEach(() => {
  closeChatFilePreview();
});

describe("openChatAttachmentPreview", () => {
  it("opens a file preview for stored chat text attachments", async () => {
    openChatAttachmentPreview({ id: "1", kind: "text", name: "说明.docx", text: "第一段" });
    expect(imagePreviewOpen()).toBe(true);
    const overlay = document.querySelector(".cdx-file-preview");
    expect(overlay?.getAttribute("role")).toBe("dialog");
    await expect.poll(() => overlay?.textContent ?? "").toContain("说明.docx");
    expect(overlay?.textContent).toContain("第一段");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(imagePreviewOpen()).toBe(false);
  });

  it("falls back to extracted text when the file url is not safe to fetch", async () => {
    openChatAttachmentPreview({
      id: "2",
      kind: "text",
      name: "月报.xlsx",
      text: "姓名 金额",
      url: "https://127.0.0.1/a.xlsx",
    });
    const overlay = document.querySelector(".cdx-file-preview");
    await expect.poll(() => overlay?.textContent ?? "").toContain("姓名 金额");
    expect(overlay?.textContent).toContain("月报.xlsx");
  });
});

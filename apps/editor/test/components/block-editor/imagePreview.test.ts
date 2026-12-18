import { describe, expect, it } from "vitest";
import { imagePreviewOpen, openImagePreview } from "@/components/editor/block-editor/tools/image/dom";

describe("openImagePreview", () => {
  it("opens a dialog overlay and closes it with Escape", () => {
    openImagePreview("blob:preview", "shot.png");
    expect(imagePreviewOpen()).toBe(true);
    const overlay = document.querySelector(".cdx-image-preview");
    expect(overlay?.getAttribute("role")).toBe("dialog");
    expect(overlay?.querySelector("img")?.getAttribute("src")).toBe("blob:preview");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(imagePreviewOpen()).toBe(false);
  });
});

import { describe, expect, it, vi } from "vitest";
import { AttachmentTool } from "@/components/editor/block-editor/tools/AttachmentTool";

function card(name: string, onOpen = vi.fn()) {
  const data = { fileId: "f1", name, size: 22, mime: "", source: "remote" as const, url: "https://example.com/f1" };
  const options = { data, config: { onOpen }, api: {}, block: { id: "b1" }, readOnly: true };
  const tool = new AttachmentTool(options as unknown as ConstructorParameters<typeof AttachmentTool>[0]);
  return tool.render();
}

describe("附件卡片", () => {
  it.each(["报价.xlsx", "说明.txt", "素材.unknown", "没有扩展名"])("%s 显示文件名，并且可以打开", (name) => {
    const onOpen = vi.fn();
    const element = card(name, onOpen);
    expect(element.querySelector(".cdx-attachment__name")?.textContent).toBe(name);
    expect(element.classList.contains("is-clickable")).toBe(true);
    expect(element.classList.contains("is-empty")).toBe(false);
    element.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

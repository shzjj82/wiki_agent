import { afterEach, describe, expect, it } from "vitest";
import EditorJS from "@editorjs/editorjs";
import Header from "@editorjs/header";
import { normalizeColorMarks, TextColorInlineTool } from "@/components/editor/block-editor/tools/FormatInlineTool";
import { cssColor } from "@/lib/document/inline";

const api = {
  styles: {
    inlineToolButton: "ce-inline-tool",
    inlineToolButtonActive: "ce-inline-tool--active",
  },
} as never;

describe("文字颜色保存后再读", () => {
  let editor: EditorJS | undefined;
  let holder: HTMLElement | undefined;

  afterEach(() => {
    editor?.destroy();
    holder?.remove();
  });

  async function boot(text: string) {
    holder = document.createElement("div");
    document.body.append(holder);
    editor = new EditorJS({
      holder,
      data: {
        blocks: [
          { type: "paragraph", data: { text } },
          { type: "header", data: { text, level: 1 } },
        ],
      },
      tools: {
        textColor: { class: TextColorInlineTool as never },
        paragraph: { inlineToolbar: ["textColor"], config: { preserveBlank: true } },
        header: { class: Header, inlineToolbar: ["textColor"] },
      },
    });
    await editor.isReady;
    return editor;
  }

  it.each([
    ["hex", '<span class="cdx-color" style="color:#787774">hello</span>'],
    ["rgb commas", '<span class="cdx-color" style="color: rgb(120, 119, 116);">hello</span>'],
    ["rgb spaces", '<span class="cdx-color" style="color: rgb(120 119 116);">hello</span>'],
    ["rgb percent", '<span class="cdx-color" style="color: rgb(47.0588% 46.6667% 45.4902%);">hello</span>'],
    ["srgb", '<span class="cdx-color" style="color: color(srgb 0.4706 0.4667 0.4549);">hello</span>'],
    ["font", '<font color="#787774">hello</font>'],
    ["span without class", '<span style="color:#787774">hello</span>'],
  ])("保存 %s 后重新打开仍能读到同一个颜色", async (_name, html) => {
    const first = await boot(html);
    normalizeColorMarks(holder!);
    const saved = await first.save();
    const paragraph = String(saved.blocks[0]?.data.text ?? "");
    const header = String(saved.blocks[1]?.data.text ?? "");
    expect(cssColor(paragraph.match(/(?:color=|color:)\s*"?([^;"']+)/i)?.[1])).toBe("#787774");
    expect(cssColor(header.match(/(?:color=|color:)\s*"?([^;"']+)/i)?.[1])).toBe("#787774");

    first.destroy();
    editor = undefined;
    holder?.remove();

    await boot(paragraph);
    normalizeColorMarks(holder!);
    const mark = holder?.querySelector("span.cdx-color, span, font");
    expect(mark).toBeInstanceOf(HTMLElement);
    const node = mark?.firstChild;
    expect(node).toBeTruthy();
    const range = document.createRange();
    range.setStart(node!, 0);
    range.setEnd(node!, node!.textContent?.length ?? 0);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    const tool = new TextColorInlineTool({ api });
    const button = tool.render();
    expect(tool.checkState()).toBe(true);
    expect(button.classList.contains("ce-inline-tool--active")).toBe(true);
    tool.surround(range);
    const swatch = [...document.querySelectorAll<HTMLButtonElement>(".ce-color-swatch--text")].find((item) => item.dataset.value === "#787774");
    expect(swatch?.classList.contains("is-active")).toBe(true);
  });
});

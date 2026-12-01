import { afterEach, describe, expect, it } from "vitest";
import EditorJS from "@editorjs/editorjs";

describe("段落空行", () => {
  let editor: EditorJS | undefined;
  let holder: HTMLElement | undefined;

  afterEach(() => {
    editor?.destroy();
    holder?.remove();
  });

  it("保存时留下空段落", async () => {
    holder = document.createElement("div");
    document.body.append(holder);
    editor = new EditorJS({
      holder,
      data: {
        blocks: [
          { type: "paragraph", data: { text: "上一行" } },
          { type: "paragraph", data: { text: "" } },
          { type: "paragraph", data: { text: "下一行" } },
        ],
      },
      tools: {
        paragraph: {
          config: { preserveBlank: true },
        },
      },
    });
    await editor.isReady;
    const saved = await editor.save();
    expect(saved.blocks.map((block) => block.data.text)).toEqual(["上一行", "", "下一行"]);
  });
});

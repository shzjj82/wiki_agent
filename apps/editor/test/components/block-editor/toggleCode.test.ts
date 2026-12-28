import { afterEach, describe, expect, it } from "vitest";
import EditorJS from "@editorjs/editorjs";
import { BoldInlineTool } from "@/components/editor/block-editor/tools/MarkInlineTool";
import { ToggleBlockTool } from "@/components/editor/block-editor/tools/ToggleBlockTool";
import { htmlToBlocks } from "@/lib/document/htmlToBlocks";
import { markdownToEditorBlocks } from "@/lib/document/markdown";
import { blocksToToggleHtml } from "@/lib/document/toggleHtml";
import { documentToMarkdown } from "@/lib/document/toMarkdown";

const SQL = "SELECT @@version;\nSET @n=<基础表数>;\n  FROM `db`.t WHERE a<b AND c>d;";
const SOURCE = `<details open>
<summary>获取参数</summary>

第一行
第二行

\`\`\`sql
${SQL}
\`\`\`

结尾
</details>`;

describe("折叠块里的代码", () => {
  let editor: EditorJS | undefined;
  let holder: HTMLElement | undefined;

  afterEach(() => {
    editor?.destroy();
    holder?.remove();
    editor = undefined;
    holder = undefined;
  });

  async function boot(blocks: ReturnType<typeof markdownToEditorBlocks>, readOnly = false) {
    holder = document.createElement("div");
    document.body.append(holder);
    editor = new EditorJS({
      holder,
      readOnly,
      data: { blocks },
      tools: {
        bold: { class: BoldInlineTool as never },
        toggle: { class: ToggleBlockTool as never, inlineToolbar: ["bold"] },
      },
    });
    await editor.isReady;
    return editor;
  }

  it("只读时也按代码块显示", async () => {
    await boot(markdownToEditorBlocks(SOURCE), true);
    expect(holder!.querySelectorAll(".cdx-toggle__body > .cdx-code")).toHaveLength(1);
    expect(holder!.querySelector(".cdx-toggle textarea")).toBeNull();
  });

  it("保存后仍是代码块", async () => {
    const first = await boot(markdownToEditorBlocks(SOURCE));
    expect(holder!.querySelectorAll(".cdx-toggle__body > .cdx-code")).toHaveLength(1);
    const saved = await first.save();
    expect(saved.blocks[0]?.data.blocks).toEqual([
      { type: "paragraph", data: { text: "第一行<br>第二行" } },
      { type: "code", data: { code: SQL, language: "sql" } },
      { type: "paragraph", data: { text: "结尾" } },
    ]);
    expect(documentToMarkdown({ blocks: saved.blocks as never })).toContain(`\`\`\`sql\n${SQL}\n\`\`\``);
  });

  it("保存编辑后的代码", async () => {
    const first = await boot(markdownToEditorBlocks(SOURCE));
    const input = holder!.querySelector<HTMLTextAreaElement>(".cdx-toggle .cdx-code__input")!;
    input.value = "SELECT 1;\nSELECT 2;";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    const saved = await first.save();
    expect(saved.blocks[0]?.data.blocks[1]).toEqual({
      type: "code",
      data: { code: "SELECT 1;\nSELECT 2;", language: "sql" },
    });
  });

  it("HTML 往返和 details 粘贴都保留代码", () => {
    const code = { type: "code", data: { code: `\n${SQL}`, language: "sql" } };
    expect(htmlToBlocks(blocksToToggleHtml([code]), { keepCode: true })).toEqual([code]);
    const pasted = htmlToBlocks('<details><summary>s</summary><pre><code class="language-sql">SELECT 1;\nSELECT 2;</code></pre></details>');
    expect(pasted[0]?.data.blocks).toEqual([{ type: "code", data: { code: "SELECT 1;\nSELECT 2;", language: "sql" } }]);
  });
});

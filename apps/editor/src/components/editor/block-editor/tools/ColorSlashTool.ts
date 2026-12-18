import type { API, BlockAPI, BlockTool, BlockToolConstructorOptions, ToolboxConfig } from "@editorjs/editorjs";
import { PALETTE, paintedPlaceholder, paletteIcon, slashColorTitle, type PaletteKind } from "../format/palette";

type ColorSlashData = {
  kind?: PaletteKind;
  value?: string | null;
};

function toolboxOf(kind: PaletteKind): ToolboxConfig {
  return PALETTE.map((item) => ({
    title: slashColorTitle(item, kind),
    icon: paletteIcon(kind, kind === "text" ? item.text : item.background),
    data: { kind, value: kind === "text" ? item.text : item.background },
  }));
}

/** / 命令里的颜色项：选中后给当前空段涂色，不在正文留下独立块。 */
function createColorSlashTool(kind: PaletteKind) {
  return class ColorSlashTool implements BlockTool {
    static get isReadOnlySupported() {
      return true;
    }

    static get toolbox() {
      return toolboxOf(kind);
    }

    private api: API;
    private block: BlockAPI | undefined;
    private data: ColorSlashData;
    private invoked = false;
    private wrapper: HTMLDivElement;

    constructor({ api, data, block }: BlockToolConstructorOptions<ColorSlashData>) {
      this.api = api;
      this.block = block;
      this.data = { kind: data.kind ?? kind, value: data.value ?? null };
      this.wrapper = document.createElement("div");
    }

    render() {
      this.wrapper.className = "hidden";
      this.wrapper.setAttribute("aria-hidden", "true");
      if (this.api.readOnly.isEnabled || this.invoked) {
        return this.wrapper;
      }
      this.invoked = true;
      window.setTimeout(() => {
        let index = this.api.blocks.getCurrentBlockIndex();
        try {
          if (this.block?.id) {
            index = this.api.blocks.getBlockIndex(this.block.id);
          }
          if (typeof index === "number" && index >= 0) {
            this.api.blocks.delete(index);
          }
        } catch {
          /* 块可能已被清掉 */
        }
        const at = typeof index === "number" && index >= 0 ? index : this.api.blocks.getBlocksCount();
        const paintKind = this.data.kind ?? kind;
        const html = paintedPlaceholder(paintKind, this.data.value ?? null);
        this.api.blocks.insert("paragraph", { text: html }, {}, at, true);
        try {
          this.api.caret.setToBlock(at, "end");
        } catch {
          /* 光标放不回去就算了 */
        }
      }, 0);
      return this.wrapper;
    }

    save() {
      return {};
    }

    validate() {
      return false;
    }
  };
}

export const ColorTextSlashTool = createColorSlashTool("text");
export const ColorBackgroundSlashTool = createColorSlashTool("background");

import type { BlockTool, BlockToolConstructorOptions } from "@editorjs/editorjs";
import type { EditorJsBlock } from "@myblog/shared";
import { t } from "@/i18n";
import { htmlToBlocks, sanitizeInline } from "@/lib/document/htmlToBlocks";
import { blocksToToggleHtml } from "@/lib/document/toggleHtml";
import { lucideSvg } from "@/lib/lucideSvg";
import { menuIcons } from "../format/menuIcons";

export type ToggleBlockData = {
  summary?: string;
  open?: boolean;
  blocks?: EditorJsBlock[];
};

const TWIST_ICON = lucideSvg("chevron-right", 16);

function nestedBlocks(value: unknown): EditorJsBlock[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is EditorJsBlock => Boolean(item) && typeof item === "object" && "type" in item);
}

/** 正文里的折叠块，对应 Markdown / HTML 的 details + summary。 */
export class ToggleBlockTool implements BlockTool {
  static get toolbox() {
    return { title: "Toggle · toggle", icon: menuIcons.toggle };
  }

  static get isReadOnlySupported() {
    return true;
  }

  static get enableLineBreaks() {
    return true;
  }

  private data: { summary: string; open: boolean; blocks: EditorJsBlock[] };
  private readOnly: boolean;
  private wrapper = document.createElement("div");
  private twist = document.createElement("button");
  private summary = document.createElement("div");
  private body = document.createElement("div");

  constructor({ data, readOnly }: BlockToolConstructorOptions<ToggleBlockData>) {
    this.readOnly = Boolean(readOnly);
    this.data = {
      summary: typeof data?.summary === "string" ? data.summary : "",
      open: typeof data?.open === "boolean" ? data.open : true,
      blocks: nestedBlocks(data?.blocks),
    };
  }

  render() {
    this.wrapper.className = "cdx-toggle";
    this.wrapper.contentEditable = "false";
    this.twist.type = "button";
    this.twist.className = "cdx-toggle__twist";
    this.twist.innerHTML = TWIST_ICON;
    this.twist.setAttribute("aria-label", t("blockEditor.toggle"));
    this.summary.className = "cdx-toggle__summary";
    this.summary.dataset.placeholder = t("blockEditor.toggleSummary");
    this.body.className = "cdx-toggle__body";
    this.body.dataset.placeholder = t("blockEditor.toggleBody");
    this.summary.innerHTML = this.data.summary;
    this.body.innerHTML = blocksToToggleHtml(this.data.blocks) || "<p><br></p>";
    this.summary.contentEditable = this.readOnly ? "false" : "true";
    this.body.contentEditable = this.readOnly ? "false" : "true";
    this.wrapper.replaceChildren(this.twist, this.summary, this.body);
    this.twist.addEventListener("click", this.onTwist);
    this.summary.addEventListener("keydown", this.onSummaryKey);
    this.paintOpen();
    return this.wrapper;
  }

  save(): ToggleBlockData {
    const summary = sanitizeInline(this.summary.innerHTML);
    const blocks = htmlToBlocks(this.body.innerHTML) as EditorJsBlock[];
    return {
      summary,
      open: this.wrapper.classList.contains("is-open"),
      blocks,
    };
  }

  destroy() {
    this.twist.removeEventListener("click", this.onTwist);
    this.summary.removeEventListener("keydown", this.onSummaryKey);
  }

  private paintOpen() {
    const open = this.data.open;
    this.wrapper.classList.toggle("is-open", open);
    this.twist.setAttribute("aria-expanded", open ? "true" : "false");
    this.body.hidden = !open;
  }

  private onTwist = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    this.data.open = !this.wrapper.classList.contains("is-open");
    this.paintOpen();
  };

  private onSummaryKey = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.shiftKey) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.data.open = true;
    this.paintOpen();
    this.body.focus();
  };
}

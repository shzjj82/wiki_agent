import type { API, BlockAPI, BlockTool, BlockToolConstructorOptions } from "@editorjs/editorjs";
import type { EditorJsBlock } from "@myblog/shared";
import { t } from "@/i18n";
import { htmlToBlocks, sanitizeInline } from "@/lib/document/htmlToBlocks";
import { blocksToToggleHtml } from "@/lib/document/toggleHtml";
import { lucideSvg } from "@/lib/lucideSvg";
import { menuIcons } from "../format/menuIcons";
import { CodeBlockTool } from "./CodeBlockTool";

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

function watchEmpty(host: HTMLElement) {
  const paint = () => {
    const empty =
      host.hasAttribute("contenteditable") &&
      !(host.textContent ?? "").replace(/[\u200b\ufeff]/g, "").trim() &&
      !host.querySelector("img, hr, table");
    host.classList.toggle("is-empty", empty);
  };
  host.addEventListener("input", paint);
  paint();
  return paint;
}

function isCode(block: EditorJsBlock): boolean {
  return block.type === "code" && Boolean(String(block.data?.code ?? "").trim());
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

  /** save() 已经清理过正文。交给 Editor.js 默认清理会删掉换行和代码里的尖括号。 */
  static get sanitize() {
    return { summary: true, open: true, blocks: true };
  }

  private api: API;
  private block: BlockAPI;
  private data: { summary: string; open: boolean; blocks: EditorJsBlock[] };
  private readOnly: boolean;
  private wrapper = document.createElement("div");
  private twist = document.createElement("button");
  private summary = document.createElement("div");
  private body = document.createElement("div");
  private codes = new Map<Element, CodeBlockTool>();
  private paintBodyEmpty: (() => void) | null = null;

  constructor({ data, readOnly, api, block }: BlockToolConstructorOptions<ToggleBlockData>) {
    this.api = api;
    this.block = block;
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
    this.summary.contentEditable = this.readOnly ? "false" : "true";
    this.renderBody();
    this.wrapper.replaceChildren(this.twist, this.summary, this.body);
    this.twist.addEventListener("click", this.onTwist);
    this.summary.addEventListener("keydown", this.onSummaryKey);
    this.paintOpen();
    return this.wrapper;
  }

  save(): ToggleBlockData {
    const summary = sanitizeInline(this.summary.innerHTML);
    const blocks = this.body.hasAttribute("contenteditable")
      ? this.readText(this.body)
      : Array.from(this.body.children).flatMap((child) => {
          const code = this.codes.get(child);
          if (!code) {
            return this.readText(child);
          }
          const data = code.save();
          return data.code.trim() ? [{ type: "code", data }] : [];
        });
    return {
      summary,
      open: this.wrapper.classList.contains("is-open"),
      blocks,
    };
  }

  destroy() {
    this.twist.removeEventListener("click", this.onTwist);
    this.summary.removeEventListener("keydown", this.onSummaryKey);
    this.clearCodes();
  }

  private readText(host: Element): EditorJsBlock[] {
    return htmlToBlocks(host.innerHTML, { keepCode: true }) as EditorJsBlock[];
  }

  private clearCodes() {
    this.codes.forEach((code) => code.destroy());
    this.codes.clear();
  }

  private renderBody() {
    this.clearCodes();
    if (!this.data.blocks.some(isCode)) {
      this.body.innerHTML = blocksToToggleHtml(this.data.blocks) || "<p><br></p>";
      this.body.contentEditable = this.readOnly ? "false" : "true";
      this.paintBodyEmpty ??= watchEmpty(this.body);
      this.paintBodyEmpty();
      return;
    }
    // 代码块单独成段，不放进可编辑区，避免被当成普通文字改写
    this.body.removeAttribute("contenteditable");
    this.body.classList.remove("is-empty");
    const children: HTMLElement[] = [];
    let pending: EditorJsBlock[] = [];
    const flush = () => {
      const html = blocksToToggleHtml(pending);
      pending = [];
      if (html) {
        children.push(this.textSegment(html));
      }
    };
    for (const block of this.data.blocks) {
      if (!isCode(block)) {
        pending.push(block);
        continue;
      }
      flush();
      children.push(this.codeSegment(block));
    }
    flush();
    this.body.replaceChildren(...children);
  }

  private textSegment(html: string): HTMLDivElement {
    const segment = document.createElement("div");
    segment.className = "cdx-toggle__text";
    segment.dataset.placeholder = t("blockEditor.toggleBody");
    segment.innerHTML = html;
    segment.contentEditable = this.readOnly ? "false" : "true";
    watchEmpty(segment);
    return segment;
  }

  private codeSegment(block: EditorJsBlock): HTMLElement {
    const code = new CodeBlockTool({
      data: { code: String(block.data?.code ?? ""), language: String(block.data?.language ?? "") },
      api: this.api,
      readOnly: this.readOnly,
      block: this.block,
    });
    const node = code.render();
    code.onLeaveEmpty = () => {
      const segment = this.textSegment("<p><br></p>");
      node.replaceWith(segment);
      this.codes.delete(node);
      code.destroy();
      segment.focus();
    };
    this.codes.set(node, code);
    return node;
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
    const target = this.body.hasAttribute("contenteditable")
      ? this.body
      : this.body.querySelector<HTMLElement>(".cdx-toggle__text, textarea");
    target?.focus();
  };
}

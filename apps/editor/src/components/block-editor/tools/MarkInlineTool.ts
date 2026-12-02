import type { API } from "@editorjs/editorjs";
import { lucideSvg } from "@/lib/lucideSvg";
import { toolLabel } from "../editorI18n";

function parentTag(tag: string): HTMLElement | null {
  const node = document.getSelection()?.anchorNode;
  const start = node instanceof Element ? node : node?.parentElement;
  return start?.closest(tag) ?? null;
}

type MarkSpec = {
  tag: "U" | "S" | "CODE";
  title: string;
  icon: "underline" | "strikethrough" | "code";
  command?: "underline" | "strikeThrough";
  shortcut?: string;
};

/** 下划线、删除线用浏览器命令；行内代码自己包一层 code。 */
function createMarkTool(spec: MarkSpec) {
  return class MarkInlineTool {
    static get isInline() {
      return true;
    }

    static get title() {
      return spec.title;
    }

    static get sanitize() {
      if (spec.tag === "CODE") {
        return { code: { class: true } };
      }
      if (spec.tag === "S") {
        return { s: {}, strike: {}, del: {} };
      }
      return { u: {} };
    }

    static get shortcut() {
      return spec.shortcut;
    }

    private api: API;
    private button: HTMLButtonElement | null = null;

    constructor({ api }: { api: API }) {
      this.api = api;
    }

    render() {
      const button = document.createElement("button");
      button.type = "button";
      const kind = spec.tag === "U" ? "underline" : spec.tag === "S" ? "strike" : "inline-code";
      button.classList.add(this.api.styles.inlineToolButton, "ce-inline-tool--mark", `ce-inline-tool--${kind}`);
      button.innerHTML = lucideSvg(spec.icon, 18);
      button.title = toolLabel(spec.title);
      button.addEventListener("mousedown", (event) => event.preventDefault());
      this.button = button;
      return button;
    }

    surround(range: Range | null) {
      if (!range) {
        return;
      }
      if (spec.command) {
        document.execCommand(spec.command);
        return;
      }
      const existing = parentTag(spec.tag);
      if (existing) {
        existing.replaceWith(...existing.childNodes);
        return;
      }
      const code = document.createElement("code");
      code.className = "cdx-inline-code";
      code.appendChild(range.extractContents());
      range.insertNode(code);
    }

    checkState() {
      const active = spec.command ? document.queryCommandState(spec.command) : Boolean(parentTag(spec.tag));
      this.button?.classList.toggle(this.api.styles.inlineToolButtonActive, active);
      return active;
    }
  };
}

export const UnderlineInlineTool = createMarkTool({ tag: "U", title: "Underline", icon: "underline", command: "underline", shortcut: "CMD+U" });
export const StrikeInlineTool = createMarkTool({ tag: "S", title: "Strikethrough", icon: "strikethrough", command: "strikeThrough", shortcut: "CMD+SHIFT+X" });
export const InlineCodeTool = createMarkTool({ tag: "CODE", title: "Inline code", icon: "code", shortcut: "CMD+E" });

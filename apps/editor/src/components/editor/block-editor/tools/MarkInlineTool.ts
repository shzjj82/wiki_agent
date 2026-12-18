import type { API } from "@editorjs/editorjs";
import { lucideSvg } from "@/lib/lucideSvg";
import { toolLabel } from "../editorI18n";

function selectionHost(): Element | null {
  const node = document.getSelection()?.anchorNode ?? null;
  return node instanceof Element ? node : node?.parentElement ?? null;
}

function parentTag(tag: string): HTMLElement | null {
  return selectionHost()?.closest(tag) ?? null;
}

function commandState(command: "bold" | "underline" | "strikeThrough"): boolean {
  if (typeof document.queryCommandState !== "function") {
    return false;
  }
  try {
    return document.queryCommandState(command);
  } catch {
    return false;
  }
}

export function inherentBold(): boolean {
  return Boolean(selectionHost()?.closest("h1, h2, h3, h4"));
}

export function inherentUnderline(): boolean {
  return Boolean(selectionHost()?.closest("a"));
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
      if (!range || (spec.tag === "U" && inherentUnderline())) {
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
      const locked = spec.tag === "U" && inherentUnderline();
      const active = !locked && (spec.command ? commandState(spec.command) : Boolean(parentTag(spec.tag)));
      if (this.button) {
        this.button.disabled = locked;
        this.button.classList.toggle(this.api.styles.inlineToolButtonActive, active);
      }
      return active;
    }
  };
}

/** 标题里的加粗是标题自带的，按钮不可点，也不显示成打开。 */
export class BoldInlineTool {
  static get isInline() {
    return true;
  }

  static get title() {
    return "Bold";
  }

  static get sanitize() {
    return { b: {}, strong: {} };
  }

  get shortcut() {
    return "CMD+B";
  }

  render() {
    const locked = inherentBold();
    return {
      icon: lucideSvg("bold", 18),
      name: "bold",
      isDisabled: locked,
      isActive: () => !inherentBold() && commandState("bold"),
      onActivate: () => {
        if (inherentBold()) {
          return;
        }
        document.execCommand("bold");
      },
    };
  }
}

export const UnderlineInlineTool = createMarkTool({ tag: "U", title: "Underline", icon: "underline", command: "underline", shortcut: "CMD+U" });
export const StrikeInlineTool = createMarkTool({ tag: "S", title: "Strikethrough", icon: "strikethrough", command: "strikeThrough", shortcut: "CMD+SHIFT+X" });
export const InlineCodeTool = createMarkTool({ tag: "CODE", title: "Inline code", icon: "code", shortcut: "CMD+E" });

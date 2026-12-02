import type { API } from "@editorjs/editorjs";
import { t } from "@/i18n";
import { lucideSvg } from "@/lib/lucideSvg";
import { cssColor } from "@/lib/document/inline";
import { toolLabel } from "../editorI18n";

const FORMAT_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "CODE", "FONT"]);

/** Notion 的一组颜色。文字用深色，背景用同一色相的浅底。第一项是默认。 */
const COLORS = [
  { key: "blockEditor.colorDefault", text: null, background: null },
  { key: "blockEditor.colorGray", text: "#787774", background: "#f1f1ef" },
  { key: "blockEditor.colorBrown", text: "#9f6b53", background: "#f4eeee" },
  { key: "blockEditor.colorOrange", text: "#d9730d", background: "#fbecdd" },
  { key: "blockEditor.colorYellow", text: "#cb912f", background: "#fbf3db" },
  { key: "blockEditor.colorGreen", text: "#448361", background: "#edf3ec" },
  { key: "blockEditor.colorBlue", text: "#337ea9", background: "#e7f3f8" },
  { key: "blockEditor.colorPurple", text: "#9065b0", background: "#f6f3f9" },
  { key: "blockEditor.colorPink", text: "#c14c8a", background: "#faf1f5" },
  { key: "blockEditor.colorRed", text: "#d44c47", background: "#fdebec" },
] as const;

type Paint = { color: string | null; background: string | null };

const RECENT_KEY = "editor:recent-text-colors";
const RECENT_LIMIT = 5;

function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter((item): item is string => typeof item === "string" && /^#[0-9a-f]{6}$/.test(item)).slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

function rememberColor(value: string | null) {
  if (!value) {
    return;
  }
  const next = [value, ...readRecent().filter((item) => item !== value)].slice(0, RECENT_LIMIT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // 无痕模式写不进本地记录时，这次选择仍然生效。
  }
}

function isColorSpan(node: HTMLElement): boolean {
  return node.tagName === "SPAN" && node.classList.contains("cdx-color");
}

function unwrapNode(node: HTMLElement) {
  node.replaceWith(...node.childNodes);
}

function stripMarks(root: ParentNode, colorOnly: boolean) {
  const elements = [...root.querySelectorAll("*")].reverse();
  for (const node of elements) {
    if (!(node instanceof HTMLElement) || !node.parentNode) {
      continue;
    }
    if (isColorSpan(node) || (!colorOnly && FORMAT_TAGS.has(node.tagName))) {
      unwrapNode(node);
    }
  }
}

function paintOf(node: HTMLElement | null): Paint {
  if (!(node instanceof HTMLElement)) {
    return { color: null, background: null };
  }
  return {
    color: cssColor(node.style.color) ?? null,
    background: cssColor(node.style.backgroundColor) ?? null,
  };
}

function firstPaint(root: ParentNode): Paint {
  const span = [...root.querySelectorAll("span.cdx-color")].find((node) => node instanceof HTMLElement);
  return paintOf(span instanceof HTMLElement ? span : null);
}

function currentPaint(): Paint {
  const node = document.getSelection()?.anchorNode;
  const host = node instanceof Element ? node : node?.parentElement;
  const span = host?.closest("span.cdx-color");
  return paintOf(span instanceof HTMLElement ? span : null);
}

function unwrapHollowColor(node: Node) {
  const parent = node.parentElement;
  if (!parent || !isColorSpan(parent)) {
    return;
  }
  const extras = [...parent.childNodes].some((child) => child !== node && !(child.nodeType === Node.TEXT_NODE && !child.textContent));
  if (!extras) {
    parent.replaceWith(...parent.childNodes);
  }
}

/** 改文字色时留下背景，改背景时留下文字色。两边都空了就把色块拆掉。 */
function applyPaint(range: Range, patch: Partial<Paint>) {
  const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const host = start?.closest("span.cdx-color");
  const around = paintOf(host instanceof HTMLElement ? host : null);
  const fragment = range.extractContents();
  const inside = firstPaint(fragment);
  stripMarks(fragment, true);
  const next: Paint = {
    color: patch.color !== undefined ? patch.color : inside.color ?? around.color,
    background: patch.background !== undefined ? patch.background : inside.background ?? around.background,
  };
  const span = document.createElement("span");
  span.append(fragment);
  if (next.color || next.background) {
    span.className = "cdx-color";
    if (next.color) {
      span.style.color = next.color;
    }
    if (next.background) {
      span.style.backgroundColor = next.background;
    }
  }
  range.insertNode(span);
  unwrapHollowColor(span);
  const selection = document.getSelection();
  const chosen = document.createRange();
  if (span.isConnected && span.className) {
    chosen.selectNodeContents(span);
  } else if (span.firstChild && span.lastChild) {
    chosen.setStartBefore(span.firstChild);
    chosen.setEndAfter(span.lastChild);
    span.replaceWith(...span.childNodes);
  }
  if (selection && chosen.startContainer.isConnected) {
    selection.removeAllRanges();
    selection.addRange(chosen);
  }
}

function clearMarks(range: Range) {
  const fragment = range.extractContents();
  stripMarks(fragment, false);
  const holder = document.createElement("span");
  holder.append(fragment);
  range.insertNode(holder);
  let parent = holder.parentElement;
  while (parent && (isColorSpan(parent) || FORMAT_TAGS.has(parent.tagName))) {
    const extras = [...parent.childNodes].some((child) => child !== holder && !(child.nodeType === Node.TEXT_NODE && !child.textContent));
    if (extras) {
      break;
    }
    const next = parent.parentElement;
    parent.replaceWith(...parent.childNodes);
    parent = next;
  }
  holder.replaceWith(...holder.childNodes);
}

/** 去掉粗体、斜体、下划线、删除线、行内代码、文字色和背景色。 */
export class ClearFormatInlineTool {
  static get isInline() {
    return true;
  }

  static get title() {
    return "Clear formatting";
  }

  /** Notion / Google 文档同款。Editor.js 的快捷键表没有反斜杠，真正的按键在 bindClearFormattingShortcut。 */
  static get shortcut() {
    return "CMD+\\";
  }

  private api: API;
  private button: HTMLButtonElement | null = null;

  constructor({ api }: { api: API }) {
    this.api = api;
  }

  render() {
    const button = document.createElement("button");
    button.type = "button";
    button.classList.add(this.api.styles.inlineToolButton, "ce-inline-tool--clear");
    button.innerHTML = lucideSvg("remove-formatting", 18);
    button.title = toolLabel("Clear formatting");
    button.addEventListener("mousedown", (event) => event.preventDefault());
    this.button = button;
    return button;
  }

  surround(range: Range | null) {
    if (!range || range.collapsed) {
      return;
    }
    clearMarks(range);
  }

  checkState() {
    this.button?.classList.remove(this.api.styles.inlineToolButtonActive);
    return false;
  }
}

/** ⌘\ / Ctrl+\ 清除选区格式。只在这篇编辑器里生效，空选区不处理。 */
export function bindClearFormattingShortcut(holder: HTMLElement) {
  const onKey = (event: KeyboardEvent) => {
    if (event.isComposing || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey) || event.key !== "\\") {
      return;
    }
    if (holder.querySelector(".codex-editor--readonly")) {
      return;
    }
    const selection = document.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      return;
    }
    const node = selection.anchorNode;
    const host = node instanceof Element ? node : node?.parentElement;
    if (!host || !holder.contains(host)) {
      return;
    }
    event.preventDefault();
    clearMarks(selection.getRangeAt(0));
    host.dispatchEvent(new InputEvent("input", { bubbles: true }));
  };
  holder.addEventListener("keydown", onKey);
  return () => holder.removeEventListener("keydown", onKey);
}

function keepColorStyle(value: string): boolean {
  const parts = value.split(";").map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((part) => /^(?:color|background-color)\s*:\s*(?:#[0-9a-f]{3,8}|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\))$/i.test(part));
}

/** 文字色和背景色在同一个面板里，和 Notion 的 A 菜单一样分成两组。 */
export class TextColorInlineTool {
  static get isInline() {
    return true;
  }

  static get title() {
    return "Text color";
  }

  static get sanitize() {
    return {
      span: {
        class: true,
        style: keepColorStyle,
      },
    };
  }

  private api: API;
  private button: HTMLButtonElement | null = null;
  private palette: HTMLElement | null = null;
  private range: Range | null = null;

  constructor({ api }: { api: API }) {
    this.api = api;
  }

  render() {
    const button = document.createElement("button");
    button.type = "button";
    button.classList.add(this.api.styles.inlineToolButton, "ce-inline-tool--color");
    button.innerHTML = `<span class="ce-color-glyph">A</span><i class="ce-color-bar"></i>`;
    button.title = toolLabel("Text color");
    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const selection = document.getSelection();
      this.range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
    });
    this.button = button;
    return button;
  }

  surround(range: Range | null) {
    if (range && !range.collapsed) {
      this.range = range.cloneRange();
    }
    if (this.palette) {
      this.closePalette();
      return;
    }
    this.openPalette();
  }

  checkState() {
    const paint = currentPaint();
    this.button?.style.setProperty("--mark-color", paint.color ?? "#e03e3e");
    this.button?.classList.toggle(this.api.styles.inlineToolButtonActive, Boolean(paint.color || paint.background));
    return Boolean(paint.color || paint.background);
  }

  private openPalette() {
    const button = this.button;
    if (!button) {
      return;
    }
    const palette = document.createElement("div");
    palette.className = "ce-color-palette";
    const paint = currentPaint();
    const recent = this.recentSection(paint.color);
    palette.append(
      ...(recent ? [recent] : []),
      this.section(t("blockEditor.colorText"), "text", paint.color, (value) => this.useTextColor(value)),
      this.section(t("blockEditor.colorBackground"), "background", paint.background, (value) => this.paint({ background: value })),
    );
    document.body.append(palette);
    const box = button.getBoundingClientRect();
    const width = palette.offsetWidth;
    const height = palette.offsetHeight;
    const left = Math.min(Math.max(8, box.left), window.innerWidth - width - 8);
    const below = box.bottom + 6;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, box.top - height - 6) : below;
    palette.style.left = `${left}px`;
    palette.style.top = `${top}px`;
    this.palette = palette;
    window.setTimeout(() => {
      document.addEventListener("mousedown", this.onOutside, true);
    }, 0);
  }

  private section(label: string, kind: "text" | "background", active: string | null, apply: (value: string | null) => void) {
    const block = document.createElement("div");
    block.className = "ce-color-section";
    const title = document.createElement("div");
    title.className = "ce-color-label";
    title.textContent = label;
    const grid = document.createElement("div");
    grid.className = "ce-color-grid";
    for (const item of COLORS) {
      const value = kind === "text" ? item.text : item.background;
      grid.append(this.swatch(kind, value, t(item.key), (value ?? null) === (active ?? null), () => apply(value)));
    }
    block.append(title, grid);
    return block;
  }

  private swatch(kind: "text" | "background", value: string | null, title: string, active: boolean, apply: () => void) {
    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.className = `ce-color-swatch ce-color-swatch--${kind}`;
    swatch.title = title;
    if (kind === "text") {
      swatch.textContent = "A";
      swatch.style.color = value ?? "#191919";
    } else {
      swatch.style.background = value ?? "#fff";
      if (!value) {
        swatch.classList.add("is-default");
      }
    }
    if (active) {
      swatch.classList.add("is-active");
    }
    swatch.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    swatch.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      apply();
      this.closePalette();
    });
    return swatch;
  }

  private recentSection(active: string | null) {
    const colors = readRecent();
    if (!colors.length) {
      return null;
    }
    const block = document.createElement("div");
    block.className = "ce-color-section";
    const title = document.createElement("div");
    title.className = "ce-color-label";
    title.textContent = t("blockEditor.colorRecent");
    const grid = document.createElement("div");
    grid.className = "ce-color-grid";
    for (const value of colors) {
      const known = COLORS.find((item) => item.text === value);
      grid.append(this.swatch("text", value, known ? t(known.key) : value, value === active, () => this.useTextColor(value)));
    }
    block.append(title, grid);
    return block;
  }

  private useTextColor(value: string | null) {
    rememberColor(value);
    this.paint({ color: value });
  }

  private paint(patch: Partial<Paint>) {
    const range = this.range;
    if (range && !range.collapsed) {
      applyPaint(range, patch);
    }
  }

  private onOutside = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Node)) {
      return;
    }
    if (this.palette?.contains(target) || this.button?.contains(target)) {
      return;
    }
    this.closePalette();
  };

  private closePalette() {
    this.palette?.remove();
    this.palette = null;
    document.removeEventListener("mousedown", this.onOutside, true);
  }
}

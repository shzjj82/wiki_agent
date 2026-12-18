import type { API } from "@editorjs/editorjs";
import { t } from "@/i18n";
import { lucideSvg } from "@/lib/lucideSvg";
import { cssColor } from "@/lib/document/inline";
import { toolLabel } from "../editorI18n";
import { PALETTE } from "../format/palette";
import { raisePopoverLayer } from "../toolbar/toolbarConvert";
import { bindToolHint } from "../format/toolHint";
import { stripFakeHighlight } from "../format/selectionHighlight";
import { readColorStyle, type ColorStyle, type Paint } from "../format/useColorStyle";
import { readRecent, rememberColor } from "./format/recentColors";
import { applyPaint, clearMarks, editableOf, ignoreHighlightCommand, isMobileSheet, keepColorStyle, normalizeColorMarks } from "./format/paint";

export { normalizeColorMarks };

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
      font: {
        color: true,
      },
    };
  }

  private api: API;
  private button: HTMLButtonElement | null = null;
  private palette: HTMLElement | null = null;
  private sheetOverlay: HTMLElement | null = null;
  private range: Range | null = null;
  private readStyle: () => ColorStyle;

  constructor({ api, config }: { api: API; config?: { readStyle?: () => ColorStyle } }) {
    this.api = api;
    this.readStyle = config?.readStyle ?? readColorStyle;
  }

  render() {
    const button = document.createElement("button");
    button.type = "button";
    button.classList.add(this.api.styles.inlineToolButton, "ce-inline-tool--color");
    button.innerHTML = `<span class="ce-color-glyph">A</span><i class="ce-color-bar"></i>`;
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
    const paint = this.readStyle();
    const active = Boolean(paint.color || paint.background);
    this.button?.classList.toggle(this.api.styles.inlineToolButtonActive, active);
    return active;
  }

  private openPalette() {
    const button = this.button;
    if (!button) {
      return;
    }
    ignoreHighlightCommand();
    const host = editableOf(this.range?.startContainer ?? document.getSelection()?.anchorNode ?? null);
    if (host) {
      stripFakeHighlight(host);
    }
    const selection = document.getSelection();
    if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
      this.range = selection.getRangeAt(0).cloneRange();
    }
    const palette = document.createElement("div");
    palette.className = "ce-color-palette";
    const paint = this.readStyle();
    const recent = this.recentSection(paint.color);
    palette.append(
      ...(recent ? [recent] : []),
      this.section(t("blockEditor.colorText"), "text", paint.color, (value) => this.useTextColor(value)),
      this.section(t("blockEditor.colorBackground"), "background", paint.background, (value) => this.paint({ background: value })),
    );
    document.body.append(palette);
    if (isMobileSheet()) {
      this.mountSheet(palette);
      return;
    }
    const menu = button.closest(".ce-inline-toolbar")?.querySelector<HTMLElement>(".ce-popover--inline:not(.ce-popover--nested) > .ce-popover__container");
    const box = (menu ?? button).getBoundingClientRect();
    const width = Math.round(menu ? box.width : palette.offsetWidth);
    palette.style.width = `${width}px`;
    const height = palette.offsetHeight;
    const gap = 8;
    const spaceRight = window.innerWidth - box.right - gap;
    const spaceLeft = box.left - gap;
    const left = spaceRight >= width || spaceRight >= spaceLeft ? box.right + gap : box.left - gap - width;
    const overflow = box.top + height - (window.innerHeight - gap);
    const shift = overflow > 0 ? Math.min(overflow, Math.max(0, box.top - gap)) : 0;
    palette.style.left = `${Math.round(left)}px`;
    palette.style.top = `${Math.round(box.top - shift)}px`;
    raisePopoverLayer(palette);
    this.palette = palette;
    window.setTimeout(() => {
      document.addEventListener("mousedown", this.onOutside, true);
    }, 0);
  }

  /** 手机上从底部升起，不再贴在划词栏旁边。 */
  private mountSheet(palette: HTMLElement) {
    palette.classList.add("ce-color-palette--sheet");
    const handle = document.createElement("div");
    handle.className = "ce-color-sheet-handle";
    palette.prepend(handle);
    const overlay = document.createElement("button");
    overlay.type = "button";
    overlay.className = "ce-color-sheet-overlay";
    overlay.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      this.closePalette();
    });
    document.body.append(overlay);
    this.sheetOverlay = overlay;
    raisePopoverLayer(overlay);
    raisePopoverLayer(palette);
    this.palette = palette;
    window.setTimeout(() => {
      document.addEventListener("mousedown", this.onOutside, true);
    }, 0);
  }

  private section(label: string, kind: "text" | "background", active: string | undefined, apply: (value: string | null) => void) {
    const block = document.createElement("div");
    block.className = "ce-color-section";
    const title = document.createElement("div");
    title.className = "ce-color-label";
    title.textContent = label;
    const grid = document.createElement("div");
    grid.className = "ce-color-grid";
    const items = PALETTE;
    for (const item of items) {
      const value = kind === "text" ? item.text : item.background;
      const painted = value ? cssColor(value) ?? value : null;
      grid.append(this.swatch(kind, value, t(item.key), active !== undefined && (painted ?? null) === active, () => apply(value)));
    }
    block.append(title, grid);
    return block;
  }

  private swatch(kind: "text" | "background", value: string | null, title: string, active: boolean, apply: () => void) {
    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.className = `ce-color-swatch ce-color-swatch--${kind}`;
    swatch.dataset.paint = kind;
    if (value) {
      swatch.dataset.value = cssColor(value) ?? value;
    }
    bindToolHint(swatch, title);
    if (kind === "text") {
      swatch.textContent = "A";
      swatch.style.color = value ?? "#191919";
      swatch.style.borderColor = value ?? "rgba(15, 15, 15, 0.16)";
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
    });
    return swatch;
  }

  private recentSection(active: string | undefined) {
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
      const known = PALETTE.find((item) => item.text === value);
      grid.append(this.swatch("text", value, known ? t(known.key) : value, active !== undefined && (cssColor(value) ?? value) === active, () => this.useTextColor(value)));
    }
    block.append(title, grid);
    return block;
  }

  private useTextColor(value: string | null) {
    rememberColor(value);
    this.paint({ color: value });
  }

  private paint(patch: Partial<Paint>) {
    const range = this.liveRange();
    if (!range) {
      return;
    }
    applyPaint(range, patch);
    const selection = document.getSelection();
    if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
      this.range = selection.getRangeAt(0).cloneRange();
    }
    this.syncPalette();
    this.checkState();
  }

  /** 面板还开着时，按当前选区重画哪一块是选中的。点完不收起，选中框才能留在刚涂的颜色上。 */
  private syncPalette() {
    const paint = this.readStyle();
    this.palette?.querySelectorAll<HTMLElement>(".ce-color-swatch").forEach((node) => {
      const value = node.dataset.value ? cssColor(node.dataset.value) ?? node.dataset.value : null;
      const shown = node.dataset.paint === "background" ? paint.background : paint.color;
      node.classList.toggle("is-active", shown !== undefined && (value ?? null) === shown);
    });
  }

  private liveRange(): Range | null {
    const selection = document.getSelection();
    if (selection && selection.rangeCount > 0 && !selection.isCollapsed && editableOf(selection.anchorNode)) {
      return selection.getRangeAt(0).cloneRange();
    }
    const saved = this.range;
    if (saved && !saved.collapsed && saved.startContainer.isConnected && saved.endContainer.isConnected) {
      return saved.cloneRange();
    }
    return null;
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
    document.querySelector(".ce-tool-hint")?.remove();
    this.palette?.remove();
    this.palette = null;
    this.sheetOverlay?.remove();
    this.sheetOverlay = null;
    document.removeEventListener("mousedown", this.onOutside, true);
  }
}

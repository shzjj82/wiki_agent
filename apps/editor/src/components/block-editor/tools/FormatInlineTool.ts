import type { API } from "@editorjs/editorjs";
import { t } from "@/i18n";
import { lucideSvg } from "@/lib/lucideSvg";
import { cssColor } from "@/lib/document/inline";
import { toolLabel } from "../editorI18n";
import { raisePopoverLayer } from "../toolbarAnchor";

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

function isMobileSheet(): boolean {
  return window.matchMedia?.("(max-width: 767px)").matches ?? false;
}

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

/** Editor.js 用 backColor 把选区涂成这块蓝，随后再用 transparent 清掉。清的时候会把刚设置的背景一起抹掉。 */
const FAKE_HIGHLIGHT = "#a8d6ff";

function paintOf(node: HTMLElement | null): Paint {
  if (!(node instanceof HTMLElement)) {
    return { color: null, background: null };
  }
  const background = cssColor(node.style.backgroundColor) ?? null;
  return {
    color: cssColor(node.style.color) ?? null,
    background: background === FAKE_HIGHLIGHT ? null : background,
  };
}

function mergedPaint(base: Paint, patch: Partial<Paint>): Paint {
  return {
    color: patch.color !== undefined ? patch.color : base.color,
    background: patch.background !== undefined ? patch.background : base.background,
  };
}

function firstPaint(root: ParentNode): Paint {
  const span = [...root.querySelectorAll("span.cdx-color")].find((node) => node instanceof HTMLElement);
  return paintOf(span instanceof HTMLElement ? span : null);
}

function editableOf(node: Node | null): HTMLElement | null {
  const host = node instanceof Element ? node : node?.parentElement;
  const editable = host?.closest("[contenteditable='true']");
  return editable instanceof HTMLElement ? editable : null;
}

function colorSpanFrom(node: Node | null): HTMLElement | null {
  const host = node instanceof Element ? node : node?.parentElement;
  const span = host?.closest("span.cdx-color");
  return span instanceof HTMLElement ? span : null;
}

function selectionPaint(): Paint {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0) {
    return { color: null, background: null };
  }
  const range = selection.getRangeAt(0);
  const start = colorSpanFrom(range.startContainer);
  const end = colorSpanFrom(range.endContainer);
  return paintOf(start && start === end ? start : colorSpanFrom(selection.anchorNode));
}

function coversWhole(range: Range, span: HTMLElement): boolean {
  try {
    const whole = document.createRange();
    whole.selectNodeContents(span);
    return range.compareBoundaryPoints(Range.START_TO_START, whole) <= 0 && range.compareBoundaryPoints(Range.END_TO_END, whole) >= 0;
  } catch {
    return false;
  }
}

function writePaint(span: HTMLElement, paint: Paint) {
  if (!paint.color && !paint.background) {
    if (span.isConnected) {
      unwrapNode(span);
    }
    return;
  }
  span.className = "cdx-color";
  if (paint.color) {
    span.style.color = paint.color;
  } else {
    span.style.removeProperty("color");
  }
  if (paint.background) {
    span.style.backgroundColor = paint.background;
  } else {
    span.style.removeProperty("background-color");
  }
}

function stripFakeHighlight(root: ParentNode) {
  const nodes = [...root.querySelectorAll("span, font")].reverse();
  for (const node of nodes) {
    if (!(node instanceof HTMLElement) || !node.isConnected || cssColor(node.style.backgroundColor) !== FAKE_HIGHLIGHT) {
      continue;
    }
    node.style.removeProperty("background-color");
    if (node.getAttribute("style")?.trim()) {
      continue;
    }
    node.removeAttribute("style");
    const bare = node.attributes.length === 0 && !node.classList.contains("cdx-color");
    if (bare && (node.tagName === "SPAN" || node.tagName === "FONT")) {
      unwrapNode(node);
    }
  }
}

/** 挡住选区高亮的 backColor。透明清除会把用户刚涂的背景色一起清掉。 */
function ignoreHighlightCommand() {
  const current = document.execCommand?.bind(document);
  if (!current || (document.execCommand as { __colorGuard?: boolean }).__colorGuard) {
    return;
  }
  const guarded = ((command: string, showUi?: boolean, value?: string) => {
    const name = String(command).toLowerCase();
    if (name === "backcolor" || name === "hilitecolor") {
      return true;
    }
    return current(command, showUi ?? false, value);
  }) as typeof document.execCommand & { __colorGuard?: boolean };
  guarded.__colorGuard = true;
  try {
    document.execCommand = guarded;
  } catch {
    // 替换不了原生命令时，后面的样式回写仍会把背景色补回去。
  }
}

const paintTickets = new WeakMap<HTMLElement, number>();
let paintTicket = 0;

function retainPaint(span: HTMLElement | null, paint: Paint) {
  if (!span) {
    return;
  }
  const mine = ++paintTicket;
  paintTickets.set(span, mine);
  const restore = () => {
    if (!span.isConnected || paintTickets.get(span) !== mine) {
      return;
    }
    const now = paintOf(span);
    let changed = false;
    if (paint.background && now.background !== paint.background) {
      span.style.backgroundColor = paint.background;
      changed = true;
    }
    if (paint.color && now.color !== paint.color) {
      span.style.color = paint.color;
      changed = true;
    }
    if (changed) {
      notifyInput(span);
    }
  };
  window.setTimeout(restore, 0);
  window.setTimeout(restore, 220);
}

function notifyInput(node: Node | null) {
  const host = editableOf(node);
  if (!host) {
    return;
  }
  host.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

function selectSpan(span: HTMLElement) {
  const selection = document.getSelection();
  if (!selection || (colorSpanFrom(selection.anchorNode) === span && !selection.isCollapsed)) {
    return;
  }
  const chosen = document.createRange();
  chosen.selectNodeContents(span);
  selection.removeAllRanges();
  selection.addRange(chosen);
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

function sameColorSpan(range: Range): HTMLElement | null {
  const start = colorSpanFrom(range.startContainer);
  const end = colorSpanFrom(range.endContainer);
  return start && start === end ? start : null;
}

/** 改文字色时留下背景，改背景时留下文字色。两边都空了就把色块拆掉。 */
function applyPaint(range: Range, patch: Partial<Paint>) {
  ignoreHighlightCommand();
  const host = editableOf(range.commonAncestorContainer);
  if (host) {
    stripFakeHighlight(host);
  }
  const covering = sameColorSpan(range);
  if (covering && coversWhole(range, covering)) {
    const next = mergedPaint(paintOf(covering), patch);
    if (patch.background !== undefined) {
      covering.querySelectorAll("span.cdx-color").forEach((child) => {
        if (!(child instanceof HTMLElement)) {
          return;
        }
        if (patch.background) {
          child.style.backgroundColor = patch.background;
        } else {
          child.style.removeProperty("background-color");
        }
        if (!child.style.color && !child.style.backgroundColor) {
          unwrapNode(child);
        }
      });
    }
    writePaint(covering, next);
    if (covering.isConnected) {
      selectSpan(covering);
      retainPaint(covering, next);
    }
    notifyInput(host ?? covering);
    return;
  }

  const around = paintOf(covering);
  const next = mergedPaint(around, patch);
  const clearing = (patch.color === null && around.color) || (patch.background === null && around.background);
  if (!clearing && (next.color || next.background)) {
    const span = document.createElement("span");
    try {
      writePaint(span, next);
      range.surroundContents(span);
      unwrapHollowColor(span);
      const painted = span.isConnected ? span : covering;
      if (painted) {
        selectSpan(painted);
        retainPaint(painted, next);
      }
      notifyInput(host ?? span);
      return;
    } catch {
      span.remove();
    }
  }

  try {
    const fragment = range.extractContents();
    const inside = firstPaint(fragment);
    stripMarks(fragment, true);
    stripFakeHighlight(fragment);
    const painted = mergedPaint(
      { color: inside.color ?? around.color, background: inside.background ?? around.background },
      patch,
    );
    const span = document.createElement("span");
    span.append(fragment);
    if (painted.color || painted.background) {
      writePaint(span, painted);
    }
    range.insertNode(span);
    unwrapHollowColor(span);
    if (span.isConnected && span.classList.contains("cdx-color")) {
      selectSpan(span);
      retainPaint(span, painted);
    } else if (span.isConnected && span.firstChild && span.lastChild) {
      const chosen = document.createRange();
      chosen.setStartBefore(span.firstChild);
      chosen.setEndAfter(span.lastChild);
      span.replaceWith(...span.childNodes);
      const selection = document.getSelection();
      if (selection && chosen.startContainer.isConnected) {
        selection.removeAllRanges();
        selection.addRange(chosen);
      }
    }
    notifyInput(host ?? span);
  } catch {
    // 选区跨块或边界已经失效时，这次不改正文。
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
  return parts.length > 0 && parts.every((part) => /^(?:color|background-color)\s*:\s*(?:#[0-9a-f]{3,8}|rgba?\(\s*\d+(?:\s*,\s*|\s+)\d+(?:\s*,\s*|\s+)\d+(?:\s*(?:[,/])\s*[\d.]+)?\s*\))$/i.test(part));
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
  private sheetOverlay: HTMLElement | null = null;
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
    const paint = selectionPaint();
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
    const paint = selectionPaint();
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

  private section(label: string, kind: "text" | "background", active: string | null, apply: (value: string | null) => void) {
    const block = document.createElement("div");
    block.className = "ce-color-section";
    const title = document.createElement("div");
    title.className = "ce-color-label";
    title.textContent = label;
    const grid = document.createElement("div");
    grid.className = "ce-color-grid";
    const items = COLORS;
    for (const item of items) {
      const value = kind === "text" ? item.text : item.background;
      const painted = value ? cssColor(value) ?? value : null;
      grid.append(this.swatch(kind, value, t(item.key), (painted ?? null) === (active ?? null), () => apply(value)));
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
    swatch.title = title;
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
      grid.append(this.swatch("text", value, known ? t(known.key) : value, (cssColor(value) ?? value) === active, () => this.useTextColor(value)));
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
    const paint = selectionPaint();
    this.palette?.querySelectorAll<HTMLElement>(".ce-color-swatch").forEach((node) => {
      const value = node.dataset.value ? cssColor(node.dataset.value) ?? node.dataset.value : null;
      const current = node.dataset.paint === "background" ? paint.background : paint.color;
      node.classList.toggle("is-active", (value ?? null) === (current ?? null));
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
    this.palette?.remove();
    this.palette = null;
    this.sheetOverlay?.remove();
    this.sheetOverlay = null;
    document.removeEventListener("mousedown", this.onOutside, true);
  }
}

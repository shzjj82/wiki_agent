import type { API } from "@editorjs/editorjs";
import { t } from "@/i18n";
import { lucideSvg } from "@/lib/lucideSvg";
import { cssColor } from "@/lib/document/inline";
import { toolLabel } from "../editorI18n";
import { raisePopoverLayer } from "../toolbarAnchor";
import { FAKE_HIGHLIGHT, coveredText, firstText, isColorSpan, lastText, paintOf, rangeEdge, readColorStyle, selectedTextNodes, type ColorStyle, type Paint } from "../useColorStyle";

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

function mergedPaint(base: Paint, patch: Partial<Paint>): Paint {
  return {
    color: patch.color !== undefined ? patch.color : base.color,
    background: patch.background !== undefined ? patch.background : base.background,
  };
}

function editableOf(node: Node | null): HTMLElement | null {
  const host = node instanceof Element ? node : node?.parentElement;
  const editable = host?.closest("[contenteditable='true']");
  return editable instanceof HTMLElement ? editable : null;
}

function colorSpanFrom(node: Node | null): HTMLElement | null {
  let current = node instanceof Element ? node : node?.parentElement ?? null;
  while (current instanceof HTMLElement && current.getAttribute("contenteditable") !== "true") {
    if (isColorSpan(current)) {
      const paint = paintOf(current);
      if (paint.color || paint.background) {
        return current;
      }
    }
    current = current.parentElement;
  }
  return null;
}

function outerColorSpan(node: Node | null): HTMLElement | null {
  let found: HTMLElement | null = null;
  let current = node instanceof Element ? node : node?.parentElement ?? null;
  while (current instanceof HTMLElement && current.getAttribute("contenteditable") !== "true") {
    if (isColorSpan(current)) {
      const paint = paintOf(current);
      if (paint.color || paint.background) {
        found = current;
      }
    }
    current = current.parentElement;
  }
  return found;
}

function writePaint(span: HTMLElement, paint: Paint) {
  if (!paint.color && !paint.background) {
    if (span.parentNode) {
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

type TextBookmark = { host: HTMLElement; start: number; end: number };

function pointOffset(host: HTMLElement, container: Node, offset: number): number | null {
  if (container !== host && !host.contains(container)) {
    return null;
  }
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  if (container.nodeType === Node.TEXT_NODE) {
    let count = 0;
    let node = walker.nextNode();
    while (node) {
      if (node === container) {
        return count + Math.min(offset, node.textContent?.length ?? 0);
      }
      count += node.textContent?.length ?? 0;
      node = walker.nextNode();
    }
    return null;
  }
  const target = container.childNodes[offset] ?? null;
  let count = 0;
  let node = walker.nextNode();
  while (node) {
    if (target === node || (target instanceof Element && target.contains(node))) {
      return count;
    }
    count += node.textContent?.length ?? 0;
    node = walker.nextNode();
  }
  return target ? null : count;
}

function bookmarkOf(range: Range): TextBookmark | null {
  const host = editableOf(range.commonAncestorContainer) ?? editableOf(range.startContainer);
  if (!host) {
    return null;
  }
  const start = pointOffset(host, range.startContainer, range.startOffset);
  const end = pointOffset(host, range.endContainer, range.endOffset);
  if (start === null || end === null || start === end) {
    return null;
  }
  return { host, start: Math.min(start, end), end: Math.max(start, end) };
}

function rangeFromBookmark(mark: TextBookmark): Range | null {
  if (!mark.host.isConnected) {
    return null;
  }
  const walker = document.createTreeWalker(mark.host, NodeFilter.SHOW_TEXT);
  let count = 0;
  let start: { node: Text; offset: number } | null = null;
  let end: { node: Text; offset: number } | null = null;
  let node = walker.nextNode() as Text | null;
  while (node) {
    const length = node.textContent?.length ?? 0;
    if (!start && count + length >= mark.start) {
      start = { node, offset: mark.start - count };
    }
    if (!end && count + length >= mark.end) {
      end = { node, offset: mark.end - count };
      break;
    }
    count += length;
    node = walker.nextNode() as Text | null;
  }
  if (!start || !end) {
    return null;
  }
  const range = document.createRange();
  try {
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
  } catch {
    return null;
  }
  return range.collapsed ? null : range;
}

/** 并好底色之后，按原来的字把选区放回去。节点被拆开或合并时，旧的 Range 会失效。 */
function settlePaint(host: HTMLElement | null, marked: TextBookmark | null, fallback: HTMLElement | null) {
  if (host) {
    joinColorRuns(host);
  }
  const fresh = marked ? rangeFromBookmark(marked) : null;
  const tail = fresh ? outerColorSpan(fresh.endContainer) : null;
  if (tail) {
    closeTail(tail);
  }
  const selection = document.getSelection();
  if (fresh && selection) {
    selection.removeAllRanges();
    selection.addRange(fresh);
    const scope = host ?? (fresh.commonAncestorContainer instanceof Element ? fresh.commonAncestorContainer : fresh.commonAncestorContainer.parentElement);
    scope?.querySelectorAll("span.cdx-color").forEach((node) => {
      if (node instanceof HTMLElement) {
        retainPaint(node, paintOf(node));
      }
    });
  } else if (fallback?.isConnected) {
    selectSpan(fallback);
    retainPaint(fallback, paintOf(fallback));
  }
  notifyInput(host ?? fallback);
}

function topColorSpans(host: HTMLElement): HTMLElement[] {
  return [...host.querySelectorAll("span.cdx-color, font")].filter((node): node is HTMLElement => {
    return node instanceof HTMLElement && node.isConnected && isColorSpan(node) && !colorSpanFrom(node.parentElement);
  });
}

function spanBounds(span: HTMLElement, host: HTMLElement): { start: number; end: number } | null {
  const first = firstText(span);
  const last = lastText(span);
  if (!first || !last) {
    return null;
  }
  const start = pointOffset(host, first, 0);
  const end = pointOffset(host, last, last.textContent?.length ?? 0);
  if (start === null || end === null || start === end) {
    return null;
  }
  return { start, end };
}

function moveWithFollowing(node: Node, into: Node) {
  const parent = node.parentNode;
  if (!parent) {
    return;
  }
  let current: Node | null = node;
  while (current && current.parentNode === parent) {
    const next: Node | null = current.nextSibling;
    into.appendChild(current);
    current = next;
  }
}

/** 在色块内部的第 at 个字处切开。左边保留原样式，右边是同样样式的新块。 */
function splitSpan(span: HTMLElement, at: number) {
  const total = span.textContent?.replace(/[\u200b\ufeff]/g, "").length ?? 0;
  if (at <= 0 || at >= total) {
    return;
  }
  const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
  let count = 0;
  let cut: Text | null = null;
  let local = 0;
  let node = walker.nextNode() as Text | null;
  while (node) {
    const visible = node.textContent?.replace(/[\u200b\ufeff]/g, "") ?? "";
    const length = node.textContent?.length ?? 0;
    if (!visible) {
      node = walker.nextNode() as Text | null;
      continue;
    }
    if (count + visible.length > at) {
      cut = node;
      const skip = node.textContent?.match(/^[\u200b\ufeff]*/)?.[0].length ?? 0;
      local = skip + (at - count);
      if (local > length) {
        local = length;
      }
      break;
    }
    count += visible.length;
    node = walker.nextNode() as Text | null;
  }
  if (!cut) {
    return;
  }
  const rightText = local <= 0 ? cut : local >= cut.length ? null : cut.splitText(local);
  if (!rightText) {
    return;
  }
  let pivot: Node = rightText;
  let parent = pivot.parentElement;
  while (parent && parent !== span) {
    const clone = parent.cloneNode(false) as HTMLElement;
    parent.after(clone);
    moveWithFollowing(pivot, clone);
    pivot = clone;
    parent = parent.parentElement;
  }
  const right = span.cloneNode(false) as HTMLElement;
  writePaint(right, paintOf(span));
  span.after(right);
  moveWithFollowing(pivot, right);
}

/** 选区头或尾切进旧色块时，把色块从切点分开，露在选区外的那一截留住原样式。 */
function splitCrossingMarks(host: HTMLElement, start: number, end: number) {
  for (const span of topColorSpans(host)) {
    const box = spanBounds(span, host);
    if (!box || box.end <= start || box.start >= end) {
      continue;
    }
    if (box.start < start && box.end > start) {
      splitSpan(span, start - box.start);
    }
  }
  for (const span of topColorSpans(host)) {
    const box = spanBounds(span, host);
    if (!box || box.end <= start || box.start >= end) {
      continue;
    }
    if (box.start < end && box.end > end) {
      splitSpan(span, end - box.start);
    }
  }
}

function splitTextEdges(mark: TextBookmark) {
  const endRange = rangeFromBookmark(mark);
  if (endRange?.endContainer.nodeType === Node.TEXT_NODE) {
    const text = endRange.endContainer as Text;
    if (endRange.endOffset > 0 && endRange.endOffset < text.length) {
      text.splitText(endRange.endOffset);
    }
  }
  const startRange = rangeFromBookmark(mark);
  if (startRange?.startContainer.nodeType === Node.TEXT_NODE) {
    const text = startRange.startContainer as Text;
    if (startRange.startOffset > 0 && startRange.startOffset < text.length) {
      text.splitText(startRange.startOffset);
    }
  }
}

/** 选区里的字各自留下原来没改的那一项。这次只设置了背景色，文字颜色就从原色块继承。 */
function paintInPlace(host: HTMLElement, mark: TextBookmark, patch: Partial<Paint>) {
  splitCrossingMarks(host, mark.start, mark.end);
  splitTextEdges(mark);
  const fresh = rangeFromBookmark(mark);
  const start = fresh ? rangeEdge(fresh, "start") : null;
  const end = fresh ? rangeEdge(fresh, "end") : null;
  if (!fresh || !start || !end) {
    return;
  }
  const seen = new Set<HTMLElement>();
  for (const node of selectedTextNodes(fresh)) {
    const visible = node.textContent?.replace(/[\u200b\ufeff]/g, "") ?? "";
    if (!visible || coveredText(node, start, end) !== visible) {
      continue;
    }
    const owner = colorSpanFrom(node);
    const box = owner ? spanBounds(owner, host) : null;
    if (owner && box && box.start >= mark.start && box.end <= mark.end) {
      if (!seen.has(owner)) {
        seen.add(owner);
        writePaint(owner, mergedPaint(paintOf(owner), patch));
        let parent = colorSpanFrom(owner.parentElement);
        while (parent) {
          const parentBox = spanBounds(parent, host);
          if (parentBox && parentBox.start >= mark.start && parentBox.end <= mark.end && !seen.has(parent)) {
            seen.add(parent);
            writePaint(parent, mergedPaint(paintOf(parent), patch));
          }
          parent = colorSpanFrom(parent.parentElement);
        }
      }
      continue;
    }
    wrapText(node, mergedPaint({ color: null, background: null }, patch));
  }
}

function wrapText(node: Text, paint: Paint) {
  if (!node.textContent?.replace(/[\u200b\ufeff]/g, "") || (!paint.color && !paint.background)) {
    return;
  }
  const span = document.createElement("span");
  node.replaceWith(span);
  span.append(node);
  writePaint(span, paint);
}

/** 新区域在结尾断开，光标落到色块外面，后面接着打字不会带上这次的颜色。 */
function closeTail(span: HTMLElement) {
  const next = span.nextSibling;
  if (next?.nodeType === Node.TEXT_NODE && next.textContent?.startsWith("\u200b")) {
    return;
  }
  if (next?.nodeType === Node.TEXT_NODE && next.textContent?.replace(/[\u200b\ufeff]/g, "")) {
    return;
  }
  span.after(document.createTextNode("\u200b"));
}

/**
 * 没样式的字只盖上这一次的设置。
 * 头尾切进旧色块时，选区外留原样；选区内这次没改的那一项从旧色块继承。
 * 只设置背景色时，原来的文字颜色留在原来的字上。
 */
function applyPaint(range: Range, patch: Partial<Paint>) {
  ignoreHighlightCommand();
  const marked = bookmarkOf(range);
  const host = marked?.host ?? editableOf(range.commonAncestorContainer);
  if (!host || !marked) {
    return;
  }
  stripFakeHighlight(host);
  if (!rangeFromBookmark(marked)) {
    return;
  }
  try {
    paintInPlace(host, marked, patch);
    removeEmptyColorMarks(host);
    settlePaint(host, marked, null);
  } catch {
    // 选区跨块或边界已经失效时，这次不改正文。
  }
}

function removeEmptyColorMarks(root: ParentNode) {
  const marks = [...root.querySelectorAll("span.cdx-color, font")].reverse();
  for (const mark of marks) {
    if (mark instanceof HTMLElement && !mark.textContent?.replace(/[\u200b\ufeff]/g, "")) {
      mark.remove();
    }
  }
}

function invisibleText(node: Node): boolean {
  return node.nodeType === Node.TEXT_NODE && !node.textContent?.replace(/[\u200b\ufeff]/g, "");
}

/** 底色相同才并成一条。只有文字色时，颜色也要相同才合并。 */
function runKey(paint: Paint): string | null {
  if (paint.background) {
    return `bg:${paint.background}`;
  }
  if (paint.color) {
    return `fg:${paint.color}`;
  }
  return null;
}

/**
 * 每个字各包一层带圆角的底色时，字和字之间会露出一条缝。
 * 底色相同的相邻字并成一块；文字色不同就只把底色提到外层，字色留在原来的字上。
 */
function joinColorRuns(root: ParentNode) {
  if (root instanceof HTMLElement) {
    joinColorChildren(root);
  }
}

function joinColorChildren(parent: HTMLElement) {
  if (parent.closest(".ce-inline-toolbar, .ce-color-palette")) {
    return;
  }
  for (const child of [...parent.children]) {
    if (child instanceof HTMLElement) {
      joinColorChildren(child);
    }
  }
  mergeColorRuns(parent);
  if (isColorSpan(parent)) {
    flattenColorNest(parent);
  }
}

function mergeColorRuns(parent: HTMLElement) {
  const children = [...parent.childNodes];
  let index = 0;
  while (index < children.length) {
    const start = children[index];
    if (!(start instanceof HTMLElement) || !isColorSpan(start)) {
      index += 1;
      continue;
    }
    const key = runKey(paintOf(start));
    if (!key) {
      index += 1;
      continue;
    }
    const run: HTMLElement[] = [start];
    let look = index + 1;
    while (look < children.length) {
      const next = children[look];
      if (invisibleText(next)) {
        look += 1;
        continue;
      }
      if (next instanceof HTMLElement && isColorSpan(next) && runKey(paintOf(next)) === key) {
        run.push(next);
        look += 1;
        continue;
      }
      break;
    }
    if (run.length > 1) {
      const background = paintOf(start).background;
      const sameColor = run.every((item) => paintOf(item).color === paintOf(start).color);
      if (sameColor || !background) {
        const first = run[0];
        for (const extra of run.slice(1)) {
          first.append(...extra.childNodes);
          extra.remove();
        }
      } else {
        const wrapper = document.createElement("span");
        parent.insertBefore(wrapper, run[0]);
        writePaint(wrapper, { color: null, background });
        for (const item of run) {
          const color = paintOf(item).color;
          if (color) {
            writePaint(item, { color, background: null });
            wrapper.append(item);
          } else {
            wrapper.append(...item.childNodes);
            item.remove();
          }
        }
      }
      for (let cursor = index + 1; cursor < look; cursor += 1) {
        const mid = children[cursor];
        if (!run.includes(mid as HTMLElement)) {
          mid.parentNode?.removeChild(mid);
        }
      }
    }
    index = look;
  }
}

/** 外层只剩一个色块时，合成一层，避免底色和字色各包一次又露出圆角。 */
function flattenColorNest(parent: HTMLElement) {
  const kids = [...parent.childNodes].filter((node) => !invisibleText(node));
  const child = kids.length === 1 ? kids[0] : null;
  if (!(child instanceof HTMLElement) || !isColorSpan(child)) {
    return;
  }
  const outer = paintOf(parent);
  const inner = paintOf(child);
  writePaint(parent, {
    color: inner.color ?? outer.color,
    background: inner.background ?? outer.background,
  });
  parent.append(...child.childNodes);
  child.remove();
  flattenColorNest(parent);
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

/** 浏览器保存时会把 #hex 写成 rgb() 或 color(srgb)。认不出的写法会被整段删掉，刷新后颜色和选中态就一起没了。 */
function keepColorStyle(value: string): boolean {
  const parts = value.split(";").map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((part) => {
    const matched = /^(?:color|background-color)\s*:\s*(.+)$/i.exec(part);
    return Boolean(matched && cssColor(matched[1]));
  });
}

function canonicalStyle(paint: Paint): string {
  return [paint.color ? `color:${paint.color}` : "", paint.background ? `background-color:${paint.background}` : ""].filter(Boolean).join(";");
}

/** 重新打开后，WebKit 可能把色标收成 font，或写成 color(srgb)。读状态之前收回带十六进制的 span。 */
export function normalizeColorMarks(root: ParentNode) {
  const nodes = [...root.querySelectorAll("font, span")];
  for (const node of nodes) {
    if (!(node instanceof HTMLElement) || node.closest(".ce-inline-toolbar, .ce-color-palette")) {
      continue;
    }
    const paint = paintOf(node);
    if (!paint.color && !paint.background) {
      continue;
    }
    const modern = /color\(|%/i.test(node.getAttribute("style") ?? "");
    if (node.tagName === "SPAN" && node.classList.contains("cdx-color") && !modern) {
      continue;
    }
    const span = node.tagName === "SPAN" ? node : document.createElement("span");
    span.className = "cdx-color";
    span.setAttribute("style", canonicalStyle(paint));
    if (span !== node) {
      span.append(...node.childNodes);
      node.replaceWith(span);
    }
  }
  joinColorRuns(root);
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
    const items = COLORS;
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
      const known = COLORS.find((item) => item.text === value);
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
    this.palette?.remove();
    this.palette = null;
    this.sheetOverlay?.remove();
    this.sheetOverlay = null;
    document.removeEventListener("mousedown", this.onOutside, true);
  }
}

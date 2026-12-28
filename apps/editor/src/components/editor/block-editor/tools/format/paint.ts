import { cssColor } from "@/lib/document/inline";
import { isMobileViewport } from "@/lib/mobile";
import { guardHighlightCommand, stripFakeHighlight } from "../../format/selectionHighlight";
import { coveredText, firstText, isColorSpan, lastText, paintOf, rangeEdge, selectedTextNodes, type Paint } from "../../format/useColorStyle";

const FORMAT_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "CODE", "FONT"]);

export function isMobileSheet(): boolean {
  return isMobileViewport();
}

export function unwrapNode(node: HTMLElement) {
  node.replaceWith(...node.childNodes);
}

export function stripMarks(root: ParentNode, colorOnly: boolean) {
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

export function mergedPaint(base: Paint, patch: Partial<Paint>): Paint {
  return {
    color: patch.color !== undefined ? patch.color : base.color,
    background: patch.background !== undefined ? patch.background : base.background,
  };
}

export function editableOf(node: Node | null): HTMLElement | null {
  const host = node instanceof Element ? node : node?.parentElement;
  const editable = host?.closest("[contenteditable='true']");
  return editable instanceof HTMLElement ? editable : null;
}

export function colorSpanFrom(node: Node | null): HTMLElement | null {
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

export function outerColorSpan(node: Node | null): HTMLElement | null {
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

export function writePaint(span: HTMLElement, paint: Paint) {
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

/** 挡住选区高亮的 backColor。透明清除会把用户刚涂的背景色一起清掉。 */
export function ignoreHighlightCommand() {
  guardHighlightCommand();
}

const paintTickets = new WeakMap<HTMLElement, number>();
let paintTicket = 0;

export function retainPaint(span: HTMLElement | null, paint: Paint) {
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

export function notifyInput(node: Node | null) {
  const host = editableOf(node);
  if (!host) {
    return;
  }
  host.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

export function selectSpan(span: HTMLElement) {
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
export function applyPaint(range: Range, patch: Partial<Paint>) {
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
export function joinColorRuns(root: ParentNode) {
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

export function clearMarks(range: Range) {
  const fragment = range.extractContents();
  stripFakeHighlight(fragment);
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
  const host = editableOf(range.commonAncestorContainer);
  if (host) {
    stripFakeHighlight(host);
  }
}


/** 浏览器保存时会把 #hex 写成 rgb() 或 color(srgb)。认不出的写法会被整段删掉，刷新后颜色和选中态就一起没了。 */
export function keepColorStyle(value: string): boolean {
  const parts = value.split(";").map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((part) => {
    const matched = /^(?:color|background-color)\s*:\s*(.+)$/i.exec(part);
    return Boolean(matched && cssColor(matched[1]));
  });
}

export function canonicalStyle(paint: Paint): string {
  return [paint.color ? `color:${paint.color}` : "", paint.background ? `background-color:${paint.background}` : ""].filter(Boolean).join(";");
}


/** 重新打开后，WebKit 可能把色标收成 font，或写成 color(srgb)。读状态之前收回带十六进制的 span。 */
export function normalizeColorMarks(root: ParentNode) {
  stripFakeHighlight(root);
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


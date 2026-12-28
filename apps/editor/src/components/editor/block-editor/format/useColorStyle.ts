import { useCallback } from "react";
import { cssColor, FAKE_HIGHLIGHT } from "@/lib/document/inline";

/** Editor.js 用 backColor 把选区涂成这块蓝，随后再用 transparent 清掉。清的时候会把刚设置的背景一起抹掉。 */
export { FAKE_HIGHLIGHT };

export type Paint = { color: string | null; background: string | null };

/** 选区里这一项整段相同才有值。没有，或混在一起，就不亮。 */
export type ColorStyle = { color?: string; background?: string };

function rawColor(node: HTMLElement): string {
  if (node.tagName === "FONT") {
    const attr = node.getAttribute("color");
    if (attr) {
      return attr;
    }
  }
  const style = node.getAttribute("style") ?? "";
  const source = style.replace(/background-color\s*:[^;]*/gi, "");
  const fromAttr = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(source)?.[1]?.trim() ?? "";
  if (cssColor(fromAttr)) {
    return fromAttr;
  }
  return node.style.color || fromAttr;
}

function declaredBackground(node: HTMLElement): string {
  const fromAttr = /background-color\s*:\s*([^;]+)/i.exec(node.getAttribute("style") ?? "")?.[1]?.trim() ?? "";
  if (cssColor(fromAttr)) {
    return fromAttr;
  }
  return node.style.backgroundColor || fromAttr;
}

export function isColorSpan(node: HTMLElement): boolean {
  if (node.classList.contains("cdx-color")) {
    return true;
  }
  if (node.tagName !== "SPAN" && node.tagName !== "FONT") {
    return false;
  }
  const background = cssColor(declaredBackground(node));
  return Boolean(cssColor(rawColor(node)) || (background && background !== FAKE_HIGHLIGHT));
}

function paintedChannel(node: HTMLElement, kind: "color" | "background"): string | null {
  const raw = kind === "color" ? rawColor(node) : declaredBackground(node);
  const parsed = cssColor(raw);
  if (parsed) {
    return parsed === FAKE_HIGHLIGHT && kind === "background" ? null : parsed;
  }
  // 指定值还在，只是写法暂时对不上色板。用浏览器实际画出的颜色来对。
  if (!raw || /^(?:transparent|inherit|currentcolor)$/i.test(raw.trim()) || !/^color\(/i.test(raw.trim())) {
    return null;
  }
  const computed = cssColor(kind === "color" ? getComputedStyle(node).color : getComputedStyle(node).backgroundColor);
  return computed && computed !== FAKE_HIGHLIGHT ? computed : null;
}

export function paintOf(node: HTMLElement | null): Paint {
  if (!(node instanceof HTMLElement)) {
    return { color: null, background: null };
  }
  return {
    color: paintedChannel(node, "color"),
    background: paintedChannel(node, "background"),
  };
}

/** 字色留在内层、底色提到外层时，两层都算在这个字上。靠内的那一层优先。 */
function paintAt(node: Node | null): Paint {
  const paint: Paint = { color: null, background: null };
  let current = node instanceof Element ? node : node?.parentElement ?? null;
  while (current instanceof HTMLElement && current.getAttribute("contenteditable") !== "true") {
    if (isColorSpan(current)) {
      const own = paintOf(current);
      if (!paint.color && own.color) {
        paint.color = own.color;
      }
      if (!paint.background && own.background) {
        paint.background = own.background;
      }
    }
    current = current.parentElement;
  }
  return paint;
}

export function firstText(node: Node): Text | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return node as Text;
  }
  for (const child of node.childNodes) {
    const found = firstText(child);
    if (found) {
      return found;
    }
  }
  return null;
}

export function lastText(node: Node): Text | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return node as Text;
  }
  for (let index = node.childNodes.length - 1; index >= 0; index -= 1) {
    const found = lastText(node.childNodes[index]!);
    if (found) {
      return found;
    }
  }
  return null;
}

export function rangeEdge(range: Range, edge: "start" | "end"): { node: Text; offset: number } | null {
  const container = edge === "start" ? range.startContainer : range.endContainer;
  const offset = edge === "start" ? range.startOffset : range.endOffset;
  if (container.nodeType === Node.TEXT_NODE) {
    return { node: container as Text, offset };
  }
  const child = container.childNodes[edge === "start" ? offset : offset - 1];
  const text = child ? (edge === "start" ? firstText(child) : lastText(child)) : null;
  if (!text) {
    return null;
  }
  return { node: text, offset: edge === "start" ? 0 : text.length };
}

export function coveredText(node: Text, start: { node: Text; offset: number }, end: { node: Text; offset: number }): string {
  const from = node === start.node ? start.offset : 0;
  const to = node === end.node ? end.offset : node.length;
  return node.data.slice(from, to).replace(/[\u200b\ufeff]/g, "");
}

function selectionRoot(range: Range): Node {
  let root: Node | null = range.commonAncestorContainer;
  while (root && (!root.contains(range.startContainer) || !root.contains(range.endContainer))) {
    root = root.parentNode;
  }
  return root ?? range.commonAncestorContainer;
}

export function selectedTextNodes(range: Range): Text[] {
  const start = rangeEdge(range, "start");
  const end = rangeEdge(range, "end");
  if (!start || !end) {
    return [];
  }
  const root = selectionRoot(range);
  const texts: Text[] = [];
  if (root.nodeType === Node.TEXT_NODE) {
    texts.push(root as Text);
  } else {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      texts.push(node as Text);
      node = walker.nextNode();
    }
  }
  const from = texts.indexOf(start.node);
  const to = texts.indexOf(end.node);
  if (from < 0 || to < 0) {
    return [];
  }
  return texts.slice(Math.min(from, to), Math.max(from, to) + 1).filter((node) => coveredText(node, start, end));
}

/**
 * 文字色和背景色分开判断。
 * 选区里每个字的这一项都相同，才返回要点亮的颜色；缺了或混在一起就不亮。
 * 底色在外层、字色在内层时，两层都算在这个字上。
 */
export function readColorStyle(): ColorStyle {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0) {
    return {};
  }
  const range = selection.getRangeAt(0);
  const nodes = range.collapsed ? [] : selectedTextNodes(range);
  const paints = nodes.length > 0 ? nodes.map((node) => paintAt(node)) : [paintAt(range.startContainer)];
  const channel = (kind: "color" | "background"): string | undefined => {
    const first = paints[0]?.[kind] ?? null;
    if (!first || paints.some((paint) => paint[kind] !== first)) {
      return undefined;
    }
    return first;
  };
  return { color: channel("color"), background: channel("background") };
}

/** 当前选区的文字色和背景色。色板和工具栏按钮都用这个结果决定哪一块亮着。 */
export function useColorStyle() {
  return useCallback(readColorStyle, []);
}

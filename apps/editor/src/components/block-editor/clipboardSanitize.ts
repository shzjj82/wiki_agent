const GHOST = /[\u200b\ufeff]/g;
const LEADING_NBSP = /^[\u00a0]+/;
const LEADING_SPACE = /^[\u00a0 \t]+/;

/** Editor.js / 色块光标锚点、空段占位。Windows 剪贴板会把它们收成普通空格。 */
export function sanitizeCopiedText(text: string): string {
  return text
    .replace(GHOST, "")
    .replace(/(^|\n|\r)[\u00a0 \t]+/g, "$1")
    .replace(/\u00a0/g, " ");
}

const BLOCK_PARENT = new Set(["P", "DIV", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "TD", "TH"]);
const BLOCK_BREAK = new Set(["P", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "TR", "BR"]);
const BLOCK_CLASS = /(^|\s)(ce-paragraph|ce-header|cdx-block|cdx-list__item|cdx-quote|ce-block)(\s|$)/;

function isBlockElement(el: Element): boolean {
  if (el.tagName === "BR" || BLOCK_BREAK.has(el.tagName)) {
    return true;
  }
  return el.tagName === "DIV" && BLOCK_CLASS.test(el.className);
}

function firstTextInBlock(node: Text): boolean {
  let cursor: Node | null = node;
  while (cursor) {
    let prev = cursor.previousSibling;
    while (prev) {
      if (prev.nodeName === "BR") {
        return true;
      }
      const visible = (prev.textContent ?? "").replace(GHOST, "").replace(LEADING_NBSP, "");
      if (visible.length > 0) {
        return false;
      }
      prev = prev.previousSibling;
    }
    const parent: HTMLElement | null = cursor.parentElement;
    if (!parent || parent.tagName === "BODY" || parent.id === "clipboard-sanitize-root") {
      return true;
    }
    if (BLOCK_PARENT.has(parent.tagName)) {
      return true;
    }
    cursor = parent;
  }
  return true;
}

function sanitizeNode(node: Node) {
  if (node.nodeType === Node.TEXT_NODE) {
    let text = (node.textContent ?? "").replace(GHOST, "");
    if (firstTextInBlock(node as Text)) {
      // 段首占位会被 Windows 收成普通空格，连同 nbsp 一起清掉
      text = text.replace(LEADING_SPACE, "");
    }
    node.textContent = text.replace(/\u00a0/g, " ");
    return;
  }
  if (!(node instanceof Element)) {
    return;
  }
  // 先处理子节点，再清掉只剩空壳的色块锚点
  [...node.childNodes].forEach((child) => sanitizeNode(child));
  if (node.matches("span.cdx-color, font") && !(node.textContent ?? "").replace(GHOST, "").trim()) {
    node.remove();
  }
}

/** 去掉 HTML 片段里的零宽字符和段首占位空格，保留用户自己打的空格。 */
export function sanitizeCopiedHtml(html: string): string {
  if (!html) {
    return html;
  }
  const fragment = html.match(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/);
  const source = fragment?.[1] ?? html;
  // Windows 可能已把零宽字符收成普通空格，所以段首空白也要再扫一遍
  if (!/[\u200b\ufeff\u00a0]/.test(source) && !/&nbsp;/i.test(source) && !/(^|>)[ \t]+/.test(source)) {
    return html;
  }
  const doc = new DOMParser().parseFromString(`<div id="clipboard-sanitize-root">${source}</div>`, "text/html");
  const root = doc.getElementById("clipboard-sanitize-root") ?? doc.body;
  sanitizeNode(root);
  return root.innerHTML;
}

/** 从选区 DOM 生成纯文本，避免 Windows 把 \u200b 先收成普通空格后再清理不到。 */
export function plainTextFromNode(node: Node): string {
  let out = "";
  const walk = (current: Node) => {
    if (current.nodeType === Node.TEXT_NODE) {
      out += current.textContent ?? "";
      return;
    }
    if (!(current instanceof Element)) {
      return;
    }
    if (current.tagName === "BR") {
      out += "\n";
      return;
    }
    const block = isBlockElement(current);
    if (block && out && !out.endsWith("\n")) {
      out += "\n";
    }
    current.childNodes.forEach((child) => walk(child));
    if (block && !out.endsWith("\n")) {
      out += "\n";
    }
  };
  walk(node);
  return out.replace(/\n+$/, "");
}

export function htmlFromSelection(selection: Selection): string {
  const container = document.createElement("div");
  for (let i = 0; i < selection.rangeCount; i += 1) {
    container.append(selection.getRangeAt(i).cloneContents());
  }
  return container.innerHTML;
}

function cloneSelectionRoot(selection: Selection): HTMLDivElement {
  const container = document.createElement("div");
  container.id = "clipboard-sanitize-root";
  for (let i = 0; i < selection.rangeCount; i += 1) {
    container.append(selection.getRangeAt(i).cloneContents());
  }
  return container;
}

/** 复制时用选区 DOM 清理，不要依赖 selection.toString()（Windows 会先把零宽字符变成空格）。 */
export function sanitizeSelectionClipboard(selection: Selection): { text: string; html: string } {
  const container = cloneSelectionRoot(selection);
  const rawHtml = container.innerHTML;
  sanitizeNode(container);
  return {
    text: sanitizeCopiedText(plainTextFromNode(container)),
    html: container.innerHTML || rawHtml,
  };
}

export function selectionNeedsSanitize(selection: Selection): boolean {
  const rawHtml = htmlFromSelection(selection);
  const rawText = selection.toString();
  const cleaned = sanitizeSelectionClipboard(selection);
  return cleaned.text !== rawText || cleaned.html !== rawHtml;
}

export function copiedNeedsSanitize(text: string, html: string): boolean {
  return sanitizeCopiedText(text) !== text || (html.length > 0 && sanitizeCopiedHtml(html) !== html);
}

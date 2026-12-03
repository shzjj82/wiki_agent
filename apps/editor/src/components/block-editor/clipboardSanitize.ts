const GHOST = /[\u200b\ufeff]/g;
const LEADING_NBSP = /^[\u00a0]+/;

/** Editor.js / 色块光标锚点、空段占位。Windows 剪贴板会把它们收成普通空格。 */
export function sanitizeCopiedText(text: string): string {
  return text
    .replace(GHOST, "")
    .replace(/(^|\n|\r)[\u00a0]+/g, "$1")
    .replace(/\u00a0/g, " ");
}

const BLOCK_PARENT = new Set(["P", "DIV", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "TD", "TH"]);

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
      text = text.replace(LEADING_NBSP, "");
    }
    node.textContent = text.replace(/\u00a0/g, " ");
    return;
  }
  node.childNodes.forEach((child) => sanitizeNode(child));
}

/** 去掉 HTML 片段里的零宽字符和段首 nbsp，保留用户自己打的空格。 */
export function sanitizeCopiedHtml(html: string): string {
  if (!html) {
    return html;
  }
  const fragment = html.match(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/);
  const source = fragment?.[1] ?? html;
  if (!/[\u200b\ufeff\u00a0]/.test(source) && !/&nbsp;/i.test(source)) {
    return html;
  }
  const doc = new DOMParser().parseFromString(`<div id="clipboard-sanitize-root">${source}</div>`, "text/html");
  const root = doc.getElementById("clipboard-sanitize-root") ?? doc.body;
  sanitizeNode(root);
  return root.innerHTML;
}

export function htmlFromSelection(selection: Selection): string {
  const container = document.createElement("div");
  for (let i = 0; i < selection.rangeCount; i += 1) {
    container.append(selection.getRangeAt(i).cloneContents());
  }
  return container.innerHTML;
}

export function copiedNeedsSanitize(text: string, html: string): boolean {
  return sanitizeCopiedText(text) !== text || (html.length > 0 && sanitizeCopiedHtml(html) !== html);
}

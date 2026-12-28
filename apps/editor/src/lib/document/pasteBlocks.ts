import type { EditorJsBlock } from "@myblog/shared";
import { markdownToEditorBlocks } from "@/lib/document/markdown";

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function paragraphBlocks(text: string): EditorJsBlock[] {
  return text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => ({
      type: "paragraph",
      data: { text: escapeText(part).replace(/\n/g, "<br>") },
    }));
}

/** 超过这个长度或行数，就不要走 Editor.js 按行同步插块 */
export const LARGE_PASTE_CHARS = 8000;
export const LARGE_PASTE_LINES = 80;

export function isLargePaste(text: string): boolean {
  if (text.length >= LARGE_PASTE_CHARS) {
    return true;
  }
  let lines = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) {
      lines += 1;
      if (lines >= LARGE_PASTE_LINES) {
        return true;
      }
    }
  }
  return false;
}

/** 标题、列表、围栏、表格、引用，当作 Markdown 源文 */
export function looksLikeMarkdown(text: string): boolean {
  return /^(#{1,6}\s|```|\|.+\||>\s|\s*([-*+]|\d+\.)\s)/m.test(text);
}

/** 源文里写了 details / summary，按 HTML 折叠块解析 */
export function looksLikeDetailsHtml(text: string): boolean {
  return /<\s*details\b/i.test(text);
}

export function isMarkdownFileName(name: string): boolean {
  return /\.(md|markdown)$/i.test(name);
}

/** 粘贴正文转成块：Markdown 文件或像 Markdown 的长文走解析，其余按空行分段 */
export function blocksFromPaste(text: string, asMarkdown: boolean): EditorJsBlock[] {
  const source = text.replace(/\r\n?/g, "\n");
  if (asMarkdown || looksLikeMarkdown(source) || looksLikeDetailsHtml(source)) {
    return markdownToEditorBlocks(source);
  }
  return paragraphBlocks(source);
}

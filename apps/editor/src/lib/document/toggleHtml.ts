import type { EditorJsBlock } from "@myblog/shared";
import { normalizeWidths } from "./tableWidths";

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

type ListItem = { content?: string; items?: ListItem[] };

function listHtml(style: string, items: ListItem[]): string {
  const tag = style === "ordered" ? "ol" : "ul";
  const body = items
    .map((item) => {
      const nested = item.items?.length ? listHtml(style, item.items) : "";
      return `<li>${item.content ?? ""}${nested}</li>`;
    })
    .join("");
  return `<${tag}>${body}</${tag}>`;
}

/** 折叠块正文用的语义 HTML，保存时还能被 htmlToBlocks 还原成块。 */
export function blocksToToggleHtml(blocks: EditorJsBlock[]): string {
  return blocks.map((block) => blockToToggleHtml(block)).filter(Boolean).join("");
}

function blockToToggleHtml(block: EditorJsBlock): string {
  const data = block.data ?? {};
  switch (block.type) {
    case "header": {
      const level = Math.min(4, Math.max(1, Number(data.level) || 2));
      return `<h${level}>${String(data.text ?? "")}</h${level}>`;
    }
    case "paragraph":
      return `<p>${String(data.text ?? "")}</p>`;
    case "quote":
      return `<blockquote>${String(data.text ?? "")}</blockquote>`;
    case "list": {
      const items = Array.isArray(data.items) ? (data.items as ListItem[]) : [];
      return items.length ? listHtml(String(data.style ?? "unordered"), items) : "";
    }
    case "code": {
      const code = escapeText(String(data.code ?? "").replace(/\n$/, ""));
      const language = String(data.language ?? "").replace(/[^\w+#.-]/g, "");
      const attr = language && language !== "plain" ? ` data-language="${language}"` : "";
      // 包一层 code，避免 HTML 解析吃掉 pre 开头的换行
      return code.trim() ? `<pre${attr}><code>${code}</code></pre>` : "";
    }
    case "table": {
      const rows = Array.isArray(data.content) ? (data.content as string[][]) : [];
      if (!rows.length) {
        return "";
      }
      const head = Boolean(data.withHeadings);
      const columns = Math.max(0, ...rows.map((row) => row.length));
      const widths = normalizeWidths(data.widths, columns);
      const cols = widths ? `<colgroup>${widths.map((width) => `<col style="width:${width}%">`).join("")}</colgroup>` : "";
      return `<table>${cols}${rows
        .map((row, index) => {
          const cell = head && index === 0 ? "th" : "td";
          return `<tr>${row.map((value) => `<${cell}>${value ?? ""}</${cell}>`).join("")}</tr>`;
        })
        .join("")}</table>`;
    }
    case "delimiter":
      return "<hr>";
    case "toggle": {
      const nested = Array.isArray(data.blocks) ? (data.blocks as EditorJsBlock[]) : [];
      const open = data.open ? " open" : "";
      return `<details${open}><summary>${String(data.summary ?? "")}</summary>${blocksToToggleHtml(nested)}</details>`;
    }
    case "image": {
      const file = data.file as { url?: string } | undefined;
      const url = String(file?.url || data.url || "");
      if (!/^https?:\/\//i.test(url) && !url.startsWith("import-image://")) {
        return "";
      }
      return `<img src="${escapeText(url)}" alt="${escapeText(String(data.caption ?? ""))}">`;
    }
    default:
      return typeof data.text === "string" ? `<p>${data.text}</p>` : "";
  }
}

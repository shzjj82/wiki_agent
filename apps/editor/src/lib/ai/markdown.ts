import type { EditorJsBlock } from "@myblog/shared";
import { normalizeCodeLanguage } from "@/lib/document/codeLint";
import { elixirFromOutline, normalizeMindMap, outlineFromElixir } from "@/lib/document/mindmap";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderEmphasis(text: string): string {
  let out = text;
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  out = out.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, "$1<em>$2</em>");
  return out;
}

function renderInline(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`\n]+)`/g, '<code class="md-inline-code">$1</code>');
  // 链接先摘出来。否则后面的斜体规则会把网址里的下划线和 target="_blank" 配成一对，地址被截断。
  const links: string[] = [];
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_all, label: string, href: string) => {
    links.push(`<a href="${href}" target="_blank" rel="noopener">${renderEmphasis(label)}</a>`);
    return `\u0000${links.length - 1}\u0000`;
  });
  out = renderEmphasis(out);
  return out.replace(/\u0000(\d+)\u0000/g, (_all, index: string) => links[Number(index)] ?? "");
}

function splitTableRow(line: string): string[] {
  let raw = line.trim();
  if (raw.startsWith("|")) {
    raw = raw.slice(1);
  }
  if (raw.endsWith("|")) {
    raw = raw.slice(0, -1);
  }
  return raw.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  if (cells.length < 2) {
    return false;
  }
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function isTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes("|") && !isTableSeparator(trimmed);
}

type ListNode = { text: string; ordered: boolean; children: ListNode[] };

type Block =
  | { kind: "code"; lang: string; code: string }
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "quote"; lines: string[] }
  | { kind: "ul"; items: ListNode[] }
  | { kind: "ol"; items: ListNode[] }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "p"; text: string }
  | { kind: "hr" };

function parseListMarker(line: string): { indent: number; ordered: boolean; text: string } | null {
  const match = /^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/.exec(line);
  if (!match) {
    return null;
  }
  return {
    indent: (match[1] ?? "").replace(/\t/g, "    ").length,
    ordered: Boolean(match[3]),
    text: match[4] ?? "",
  };
}

/** 按缩进收成树。同一层标记变了就分成相邻的列表，子项留在父项里面。 */
function listForest(lines: string[], start: number): { nodes: ListNode[]; next: number } {
  const flat: { indent: number; ordered: boolean; text: string }[] = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) {
      let look = i + 1;
      while (look < lines.length && !(lines[look] ?? "").trim()) {
        look += 1;
      }
      if (!parseListMarker(lines[look] ?? "")) {
        break;
      }
      i = look;
      continue;
    }
    const marker = parseListMarker(line);
    if (!marker) {
      break;
    }
    flat.push(marker);
    i += 1;
  }
  const roots: ListNode[] = [];
  const stack: { indent: number; node: ListNode }[] = [];
  for (const item of flat) {
    const node: ListNode = { text: item.text, ordered: item.ordered, children: [] };
    while (stack.length > 0 && stack[stack.length - 1]!.indent >= item.indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.node.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push({ indent: item.indent, node });
  }
  return { nodes: roots, next: i };
}

function pushLists(blocks: Block[], nodes: ListNode[]) {
  let group: ListNode[] = [];
  const flush = () => {
    if (!group.length) {
      return;
    }
    blocks.push({ kind: group[0]!.ordered ? "ol" : "ul", items: group });
    group = [];
  };
  for (const node of nodes) {
    if (group.length && group[0]!.ordered !== node.ordered) {
      flush();
    }
    group.push(node);
  }
  flush();
}

function listToHtml(nodes: ListNode[]): string {
  const parts: string[] = [];
  let group: ListNode[] = [];
  const flush = () => {
    if (!group.length) {
      return;
    }
    const ordered = group[0]!.ordered;
    const tag = ordered ? "ol" : "ul";
    const cls = ordered ? "md-ol" : "md-ul";
    parts.push(
      `<${tag} class="${cls}">${group
        .map((node) => `<li>${renderInline(node.text)}${node.children.length ? listToHtml(node.children) : ""}</li>`)
        .join("")}</${tag}>`,
    );
    group = [];
  };
  for (const node of nodes) {
    if (group.length && group[0]!.ordered !== node.ordered) {
      flush();
    }
    group.push(node);
  }
  flush();
  return parts.join("");
}

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";

    if (/^\s*```/.test(line)) {
      const lang = line.replace(/^\s*```/, "").trim();
      i += 1;
      const codeLines: string[] = [];
      while (i < lines.length && !/^\s*```/.test(lines[i] ?? "")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length) {
        i += 1;
      }
      blocks.push({ kind: "code", lang, code: codeLines.join("\n") });
      continue;
    }

    // GFM 表格：表头 + 分隔行 + 数据行
    if (
      isTableRow(line) &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1] ?? "")
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i] ?? "")) {
        const cells = splitTableRow(lines[i] ?? "");
        while (cells.length < headers.length) {
          cells.push("");
        }
        rows.push(cells.slice(0, headers.length));
        i += 1;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    if (/^\s*---+\s*$/.test(line) || /^\s*\*\*\*+\s*$/.test(line)) {
      blocks.push({ kind: "hr" });
      i += 1;
      continue;
    }

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({
        kind: "heading",
        level: Math.min(3, heading[1]!.length) as 1 | 2 | 3,
        text: heading[2]!.trim(),
      });
      i += 1;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? "")) {
        quoteLines.push((lines[i] ?? "").replace(/^\s*>\s?/, ""));
        i += 1;
      }
      blocks.push({ kind: "quote", lines: quoteLines });
      continue;
    }

    if (parseListMarker(line)) {
      const list = listForest(lines, i);
      pushLists(blocks, list.nodes);
      i = list.next;
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const para: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() &&
      !/^\s*```/.test(lines[i] ?? "") &&
      !/^(#{1,6})\s+/.test(lines[i] ?? "") &&
      !/^\s*>\s?/.test(lines[i] ?? "") &&
      !parseListMarker(lines[i] ?? "") &&
      !/^\s*---+\s*$/.test(lines[i] ?? "") &&
      !(
        isTableRow(lines[i] ?? "") &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1] ?? "")
      )
    ) {
      para.push(lines[i] ?? "");
      i += 1;
    }
    blocks.push({ kind: "p", text: para.join("\n") });
  }

  return blocks;
}

function blockToHtml(block: Block): string {
  switch (block.kind) {
    case "code": {
      const langClass = block.lang ? ` language-${escapeHtml(block.lang)}` : "";
      return `<pre class="md-pre"><code class="${langClass.trim()}">${escapeHtml(block.code)}</code></pre>`;
    }
    case "heading":
      return `<h${block.level} class="md-h">${renderInline(block.text)}</h${block.level}>`;
    case "quote":
      return `<blockquote class="md-quote">${block.lines
        .map((line) => `<p>${renderInline(line)}</p>`)
        .join("")}</blockquote>`;
    case "ul":
    case "ol":
      return listToHtml(block.items);
    case "table": {
      const thead = `<thead><tr>${block.headers
        .map((cell) => `<th>${renderInline(cell)}</th>`)
        .join("")}</tr></thead>`;
      const tbody = `<tbody>${block.rows
        .map(
          (row) =>
            `<tr>${row.map((cell) => `<td>${renderInline(cell)}</td>`).join("")}</tr>`,
        )
        .join("")}</tbody>`;
      return `<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`;
    }
    case "hr":
      return `<hr class="md-hr" />`;
    case "p":
      return `<p class="md-p">${renderInline(block.text).replace(/\n/g, "<br />")}</p>`;
    default:
      return "";
  }
}

/** 将 Editor.js blocks 转成可预览的 Markdown（确认写入前查看） */
export function blocksToPreviewMarkdown(blocks: EditorJsBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    const data = block.data ?? {};
    switch (block.type) {
      case "header": {
        const level = Math.min(3, Math.max(1, Number(data.level) || 2));
        const text = String(data.text ?? "").trim();
        if (text) {
          parts.push(`${"#".repeat(level)} ${stripHtml(text)}`);
        }
        break;
      }
      case "paragraph": {
        const text = String(data.text ?? "").trim();
        if (text) {
          parts.push(stripHtml(text));
        }
        break;
      }
      case "list": {
        const items = Array.isArray(data.items) ? data.items : [];
        const ordered = data.style === "ordered";
        const lines = previewList(items, ordered, 0);
        if (lines.length) {
          parts.push(lines.join("\n"));
        }
        break;
      }
      case "code": {
        const code = String(data.code ?? "").replace(/\n$/, "");
        if (code.trim()) {
          const language = String(data.language ?? "");
          const fence = language && language !== "plain" ? language : "";
          parts.push("```" + fence + "\n" + code + "\n```");
        }
        break;
      }
      case "table": {
        const content = Array.isArray(data.content) ? (data.content as string[][]) : [];
        if (content.length) {
          const header = content[0] ?? [];
          const sep = header.map(() => "---");
          const rows = [header, sep, ...content.slice(1)].map(
            (row) => `| ${row.map((cell) => stripHtml(String(cell ?? ""))).join(" | ")} |`,
          );
          parts.push(rows.join("\n"));
        }
        break;
      }
      case "quote": {
        const text = stripHtml(String(data.text ?? "").trim());
        if (text) {
          parts.push(text.split("\n").map((line) => `> ${line}`).join("\n"));
        }
        break;
      }
      case "image": {
        const file = data.file as { url?: string } | undefined;
        const url = file?.url || String(data.url ?? "");
        const caption = stripHtml(String(data.caption ?? "").trim());
        if (url) {
          parts.push(caption ? `![${caption}](${url})` : `![](${url})`);
        }
        break;
      }
      case "mindmap": {
        const outline = outlineFromElixir(normalizeMindMap(data, "")).replace(/\n$/, "");
        if (outline.trim()) {
          parts.push("```mindmap\n" + outline + "\n```");
        }
        break;
      }
      case "todo": {
        const items = Array.isArray(data.items) ? data.items : [];
        const lines = items
          .map((item) => {
            const row = item as { text?: string; status?: string; done?: boolean };
            const text = stripHtml(String(row.text ?? ""));
            if (!text) {
              return "";
            }
            const done = row.status === "done" || (!row.status && row.done);
            return `- [${done ? "x" : " "}] ${text}`;
          })
          .filter(Boolean);
        if (lines.length) {
          parts.push(lines.join("\n"));
        }
        break;
      }
      default: {
        const text = stripHtml(String(data.text ?? "").trim());
        if (text) {
          parts.push(text);
        }
      }
    }
  }
  return parts.join("\n\n");
}

function stripHtml(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .trim();
}

/** 流式回复里还没写完的网址先不画出来。否则地址逐字变长，下划线又会被当成斜体，收齐后再缩成链接，气泡会一直跳。 */
export function holdOpenUrls(source: string): string {
  const fences = source.match(/```/g);
  if (fences && fences.length % 2 === 1) {
    const at = source.lastIndexOf("```");
    return holdOpenUrls(source.slice(0, at)) + source.slice(at);
  }
  const withoutOpenLink = source.replace(/!?\[[^\]\n]*\]\((?:https?:\/\/[^)\s]*)?$/i, (all) => {
    const labeled = /^!?\[([^\]\n]*)\]/.exec(all);
    return labeled?.[1] ?? "";
  });
  return withoutOpenLink.replace(/(^|[\s\u3000（(])https?:\/\/[^\s\u3000，。！？、；：）】」》\]\)>]*$/i, "$1");
}

/** 聊天气泡 Markdown → 安全 HTML */
export function renderChatMarkdown(source: string, streaming = false): string {
  const raw = streaming ? holdOpenUrls(String(source ?? "")) : String(source ?? "");
  if (!raw.trim()) {
    return "";
  }
  return parseBlocks(raw).map(blockToHtml).join("");
}

function previewList(items: unknown[], ordered: boolean, depth: number): string[] {
  const lines: string[] = [];
  items.forEach((item, index) => {
    const node = typeof item === "string" ? { content: item, items: [] as unknown[] } : (item as { content?: string; items?: unknown[] });
    const text = stripHtml(String(node.content ?? ""));
    const pad = "  ".repeat(depth);
    if (text) {
      lines.push(`${pad}${ordered ? `${index + 1}. ` : "- "}${text}`);
    }
    if (Array.isArray(node.items) && node.items.length) {
      lines.push(...previewList(node.items, ordered, depth + 1));
    }
  });
  return lines;
}

type EditorListItem = { content: string; meta: Record<string, never>; items: EditorListItem[] };

function editorListItems(nodes: ListNode[]): EditorListItem[] {
  return nodes
    .map((node) => ({
      content: renderInline(node.text).trim(),
      meta: {},
      items: editorListItems(node.children),
    }))
    .filter((item) => item.content || item.items.length);
}

/** 单条回复原样转成正文块，不再经过模型总结 */
export function markdownToEditorBlocks(source: string): EditorJsBlock[] {
  const blocks: EditorJsBlock[] = [];
  for (const block of parseBlocks(source)) {
    if (block.kind === "heading") {
      const text = renderInline(block.text).trim();
      if (text) {
        blocks.push({ type: "header", data: { text, level: block.level } });
      }
      continue;
    }
    if (block.kind === "p") {
      const text = renderInline(block.text).replace(/\n/g, "<br>").trim();
      if (text) {
        blocks.push({ type: "paragraph", data: { text } });
      }
      continue;
    }
    if (block.kind === "ul" || block.kind === "ol") {
      const items = editorListItems(block.items);
      if (items.length) {
        blocks.push({
          type: "list",
          data: { style: block.kind === "ol" ? "ordered" : "unordered", meta: {}, items },
        });
      }
      continue;
    }
    if (block.kind === "quote") {
      const text = block.lines
        .map((line) => renderInline(line).trim())
        .filter(Boolean)
        .join("<br>");
      if (text) {
        blocks.push({ type: "quote", data: { text, caption: "", alignment: "left" } });
      }
      continue;
    }
    if (block.kind === "code") {
      const code = block.code.replace(/\n$/, "");
      const lang = (block.lang ?? "").trim().toLowerCase();
      if ((lang === "mindmap" || lang === "mind-map") && code.trim()) {
        blocks.push({ type: "mindmap", data: elixirFromOutline(code) });
        continue;
      }
      if (code.trim()) {
        blocks.push({
          type: "code",
          data: { code, language: normalizeCodeLanguage(block.lang) },
        });
      }
      continue;
    }
    if (block.kind === "table") {
      const content = [block.headers, ...block.rows].map((row) => row.map((cell) => cell.trim()));
      if (content.length) {
        blocks.push({ type: "table", data: { withHeadings: true, content } });
      }
      continue;
    }
    if (block.kind === "hr") {
      blocks.push({ type: "delimiter", data: {} });
    }
  }
  if (!blocks.length && source.trim()) {
    blocks.push({ type: "paragraph", data: { text: renderInline(source.trim()) } });
  }
  return blocks;
}

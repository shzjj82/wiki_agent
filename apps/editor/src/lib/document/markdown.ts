import type { EditorJsBlock } from "@myblog/shared";
import { normalizeCodeLanguage } from "@/lib/document/codeLint";
import { normalizeWidths, parseWidthsComment, widthsComment } from "@/lib/document/tableWidths";

export function escapeHtml(value: string): string {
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

export function renderInline(text: string): string {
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

export type ListNode = { text: string; ordered: boolean; children: ListNode[] };

export type Block =
  | { kind: "code"; lang: string; code: string }
  | { kind: "heading"; level: 1 | 2 | 3 | 4; text: string }
  | { kind: "quote"; lines: string[] }
  | { kind: "ul"; items: ListNode[] }
  | { kind: "ol"; items: ListNode[] }
  | { kind: "table"; headers: string[]; rows: string[][]; widths?: number[] }
  | { kind: "p"; text: string }
  | { kind: "hr" }
  | { kind: "details"; summary: string; open: boolean; blocks: Block[] };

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

function isDetailsStart(line: string): boolean {
  return /^\s*<details\b/i.test(line);
}

function detailsTagDelta(line: string): number {
  return (line.match(/<details\b/gi) ?? []).length - (line.match(/<\/details>/gi) ?? []).length;
}

function decodeHtmlText(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function stripHtmlText(value: string): string {
  return decodeHtmlText(value.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

/** 收齐一对 details，里面的 Markdown 再按块解析。没写闭合标签时收到文末。 */
function takeDetails(lines: string[], start: number): { chunk: string; next: number } {
  const chunk: string[] = [];
  let depth = 0;
  let i = start;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    chunk.push(line);
    depth += detailsTagDelta(line);
    i += 1;
    if (depth <= 0) {
      break;
    }
  }
  return { chunk: chunk.join("\n"), next: i };
}

function parseDetailsChunk(chunk: string): Block {
  const open = /<details\b[^>]*\sopen(?:\s|=|\/|>)/i.test(chunk);
  const summaryMatch = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(chunk);
  const summary = summaryMatch ? stripHtmlText(summaryMatch[1] ?? "") : "";
  let inner = chunk.replace(/^\s*<details\b[^>]*>/i, "").replace(/<\/details>\s*$/i, "");
  inner = inner.replace(/<summary\b[^>]*>[\s\S]*?<\/summary>/i, "").trim();
  return { kind: "details", summary, open, blocks: inner ? parseBlocks(inner) : [] };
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

export function parseBlocks(source: string): Block[] {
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
      const widths = parseWidthsComment(lines[i] ?? "");
      if (widths) {
        i += 1;
      }
      blocks.push({ kind: "table", headers, rows, widths: widths ?? undefined });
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
        level: Math.min(4, heading[1]!.length) as 1 | 2 | 3 | 4,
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

    if (isDetailsStart(line)) {
      const taken = takeDetails(lines, i);
      blocks.push(parseDetailsChunk(taken.chunk));
      i = taken.next;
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
      !isDetailsStart(lines[i] ?? "") &&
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

/** 将 Editor.js blocks 转成可预览的 Markdown（确认写入前查看） */
export function blocksToPreviewMarkdown(blocks: EditorJsBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    const data = block.data ?? {};
    switch (block.type) {
      case "header": {
        const level = Math.min(4, Math.max(1, Number(data.level) || 2));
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
          const widths = normalizeWidths(data.widths, header.length);
          parts.push(widths ? `${rows.join("\n")}\n${widthsComment(widths)}` : rows.join("\n"));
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
      case "toggle": {
        const summary = stripHtml(String(data.summary ?? "").trim());
        const nested = Array.isArray(data.blocks) ? (data.blocks as EditorJsBlock[]) : [];
        const body = blocksToPreviewMarkdown(nested);
        parts.push([summary, body].filter(Boolean).join("\n\n"));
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

function parsedToEditorBlocks(parsed: Block[]): EditorJsBlock[] {
  const blocks: EditorJsBlock[] = [];
  for (const block of parsed) {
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
        blocks.push({ type: "table", data: { withHeadings: true, content, ...(block.widths ? { widths: block.widths } : {}) } });
      }
      continue;
    }
    if (block.kind === "hr") {
      blocks.push({ type: "delimiter", data: {} });
      continue;
    }
    if (block.kind === "details") {
      blocks.push({
        type: "toggle",
        data: {
          summary: renderInline(block.summary).trim(),
          open: block.open,
          blocks: parsedToEditorBlocks(block.blocks),
        },
      });
    }
  }
  return blocks;
}

/** 单条回复原样转成正文块，不再经过模型总结 */
export function markdownToEditorBlocks(source: string): EditorJsBlock[] {
  const blocks = parsedToEditorBlocks(parseBlocks(source));
  if (!blocks.length && source.trim()) {
    blocks.push({ type: "paragraph", data: { text: renderInline(source.trim()) } });
  }
  return blocks;
}

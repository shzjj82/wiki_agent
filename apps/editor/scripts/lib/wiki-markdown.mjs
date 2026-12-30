/**
 * 命令行用的 Markdown ↔ Editor.js 文档转换，块结构与编辑器的 Markdown 导入保持一致。
 */

const LANGUAGES = new Set([
  "plain", "javascript", "jsx", "typescript", "tsx", "flow", "vue", "json", "html", "xml", "css", "scss", "less", "python", "java",
  "go", "rust", "c", "cpp", "csharp", "php", "ruby", "swift", "kotlin", "sql", "bash", "yaml", "ini",
]);
const ALIASES = {
  js: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", mts: "typescript", cts: "typescript", flowtype: "flow",
  py: "python", sh: "bash", shell: "bash", zsh: "bash", yml: "yaml", htm: "html",
  cs: "csharp", "c++": "cpp", cc: "cpp", kt: "kotlin", kts: "kotlin", rs: "rust", rb: "ruby",
};

function parseWidthsComment(line) {
  const match = /^<!--\s*table-widths:\s*([\d.\s]+)\s*-->$/.exec(String(line || "").trim());
  if (!match) return null;
  const widths = match[1].trim().split(/\s+/).map(Number);
  if (!widths.length || widths.some((item) => !Number.isFinite(item) || item <= 0)) return null;
  return widths;
}

function codeLanguage(raw) {
  const name = String(raw || "").trim().split(/\s+/)[0].toLowerCase();
  const mapped = ALIASES[name] ?? name;
  return LANGUAGES.has(mapped) ? mapped : "plain";
}

function escapeHtml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function decodeHtml(value) {
  return String(value)
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, "&");
}

export function stripHtml(text) {
  return decodeHtml(
    String(text || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  ).trim();
}

function emphasis(text) {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/~~([^~]+)~~/g, "<s>$1</s>")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[^\w_])_([^_\n]+)_(?![\w_])/g, "$1<em>$2</em>");
}

export function renderInline(text) {
  const kept = [];
  const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  let out = escapeHtml(text).replace(/`([^`\n]+)`/g, (_all, code) => keep(`<code class="md-inline-code">${code}</code>`));
  out = out.replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g, (_all, label, href) =>
    keep(`<a href="${href}" target="_blank" rel="noopener">${emphasis(label)}</a>`),
  );
  out = emphasis(out);
  while (/\u0000\d+\u0000/.test(out)) {
    out = out.replace(/\u0000(\d+)\u0000/g, (_all, index) => kept[Number(index)] ?? "");
  }
  return out;
}

const FENCE = /^\s*(`{3,}|~{3,})\s*([^`]*)$/;
const HEADING = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const QUOTE = /^\s*>\s?/;
const DETAILS = /^\s*<details\b/i;
const IMAGE = /^\s*!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)\s*$/;
const PAGE_LINK = /^\s*\[(.+)\]\(wiki:([^\s)]+)\)\s*$/;

export function pageLinkBlock(pageId, title) {
  return { type: "pageLink", data: { pageId, slug: pageId, title: String(title || "").trim() || "子页面" } };
}

function parsePageLink(line) {
  const match = PAGE_LINK.exec(line);
  if (!match || match[1].includes("](")) return null;
  return pageLinkBlock(match[2], match[1]);
}

function listMarker(line) {
  const match = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line);
  if (!match) return null;
  return { indent: match[1].replace(/\t/g, "    ").length, ordered: Boolean(match[3]), text: match[4] };
}

function tableCells(line) {
  let raw = line.trim();
  if (raw.startsWith("|")) raw = raw.slice(1);
  if (raw.endsWith("|") && !raw.endsWith("\\|")) raw = raw.slice(0, -1);
  return raw.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

function isTableStart(lines, i) {
  const head = lines[i] ?? "";
  const sep = lines[i + 1] ?? "";
  if (!head.includes("|") || !sep.includes("|")) return false;
  const cells = tableCells(sep);
  return cells.length >= 2 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function startsBlock(lines, i) {
  const line = lines[i] ?? "";
  return (
    FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || DETAILS.test(line) ||
    IMAGE.test(line) || Boolean(parsePageLink(line)) || Boolean(listMarker(line)) || isTableStart(lines, i)
  );
}

function takeList(lines, start, blocks) {
  const roots = [];
  const stack = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      let look = i + 1;
      while (look < lines.length && !lines[look].trim()) look += 1;
      if (!listMarker(lines[look] ?? "")) break;
      i = look;
      continue;
    }
    const marker = listMarker(line);
    if (!marker) {
      const last = stack[stack.length - 1];
      if (last && /^\s+\S/.test(line) && !startsBlock(lines, i)) {
        last.text += `\n${line.trim()}`;
        i += 1;
        continue;
      }
      break;
    }
    const node = { ...marker, children: [] };
    while (stack.length && stack[stack.length - 1].indent >= node.indent) stack.pop();
    const parent = stack[stack.length - 1];
    (parent ? parent.children : roots).push(node);
    stack.push(node);
    i += 1;
  }
  const toItem = (node) => ({
    content: renderInline(node.text).replace(/\n/g, "<br>").trim(),
    meta: {},
    items: node.children.map(toItem),
  });
  let group = [];
  const flush = () => {
    if (!group.length) return;
    const links = group.map((node) => (node.children.length ? null : parsePageLink(node.text)));
    if (links.every(Boolean)) {
      blocks.push(...links);
      group = [];
      return;
    }
    blocks.push({
      type: "list",
      data: { style: group[0].ordered ? "ordered" : "unordered", meta: {}, items: group.map(toItem) },
    });
    group = [];
  };
  for (const node of roots) {
    if (group.length && group[0].ordered !== node.ordered) flush();
    group.push(node);
  }
  flush();
  return i;
}

function takeDetails(lines, start) {
  let depth = 0;
  let fence = "";
  let i = start;
  while (i < lines.length) {
    const line = lines[i++];
    const mark = FENCE.exec(line)?.[1];
    if (mark) fence = fence ? (mark[0] === fence[0] && mark.length >= fence.length ? "" : fence) : mark;
    if (fence || mark) continue;
    depth += (line.match(/<details\b/gi) ?? []).length - (line.match(/<\/details>/gi) ?? []).length;
    if (depth <= 0) break;
  }
  const chunk = lines.slice(start, i).join("\n");
  const openTag = /^\s*<details\b[^>]*>/i.exec(chunk)?.[0] ?? "";
  let inner = chunk.slice(openTag.length).replace(/<\/details>\s*$/i, "");
  const summaryMatch = /^\s*<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(inner);
  if (summaryMatch) inner = inner.slice(summaryMatch[0].length);
  return {
    next: i,
    block: {
      type: "toggle",
      data: {
        summary: summaryMatch ? renderInline(stripHtml(summaryMatch[1]).replace(/\s+/g, " ")) : "",
        open: /\sopen(?:\s|=|\/|>)/i.test(openTag),
        blocks: parseMarkdown(inner),
      },
    },
  };
}

export function parseMarkdown(source) {
  const lines = String(source || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const mark = fence[1];
      const code = [];
      i += 1;
      while (i < lines.length) {
        const close = /^\s*(`{3,}|~{3,})\s*$/.exec(lines[i])?.[1];
        if (close && close[0] === mark[0] && close.length >= mark.length) break;
        code.push(lines[i++]);
      }
      i += 1;
      const text = code.join("\n").replace(/\n$/, "");
      if (text.trim()) blocks.push({ type: "code", data: { code: text, language: codeLanguage(fence[2]) } });
      continue;
    }
    if (DETAILS.test(line)) {
      const taken = takeDetails(lines, i);
      blocks.push(taken.block);
      i = taken.next;
      continue;
    }
    if (isTableStart(lines, i)) {
      const head = tableCells(line);
      const rows = [head];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        const cells = tableCells(lines[i++]);
        rows.push(head.map((_cell, index) => cells[index] ?? ""));
      }
      const widths = parseWidthsComment(lines[i] ?? "");
      if (widths) i += 1;
      blocks.push({
        type: "table",
        data: {
          withHeadings: true,
          content: rows.map((row) => row.map((cell) => renderInline(cell))),
          ...(widths ? { widths } : {}),
        },
      });
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ type: "delimiter", data: {} });
      i += 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const text = renderInline(heading[2]).trim();
      if (text) blocks.push({ type: "header", data: { text, level: Math.min(4, heading[1].length) } });
      i += 1;
      continue;
    }
    const image = IMAGE.exec(line);
    if (image) {
      blocks.push({ type: "image", data: { file: { url: image[2] }, caption: escapeHtml(image[1]) } });
      i += 1;
      continue;
    }
    const pageLink = parsePageLink(line);
    if (pageLink) {
      blocks.push(pageLink);
      i += 1;
      continue;
    }
    if (QUOTE.test(line)) {
      const quote = [];
      while (i < lines.length && QUOTE.test(lines[i])) quote.push(lines[i++].replace(QUOTE, ""));
      const text = quote.map((item) => renderInline(item).trim()).filter(Boolean).join("<br>");
      if (text) blocks.push({ type: "quote", data: { text, caption: "", alignment: "left" } });
      continue;
    }
    if (listMarker(line)) {
      i = takeList(lines, i, blocks);
      continue;
    }
    const para = [line];
    i += 1;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines, i)) para.push(lines[i++]);
    const text = renderInline(para.map((item) => item.trimEnd()).join("\n")).replace(/\n/g, "<br>").trim();
    if (text) blocks.push({ type: "paragraph", data: { text } });
  }
  return blocks;
}

export function markdownToDocument(source) {
  const blocks = parseMarkdown(source);
  return {
    time: Date.now(),
    version: "2.30.7",
    blocks: blocks.length ? blocks : [{ type: "header", data: { text: "", level: 1 } }],
  };
}

export function titleFromMarkdown(source, fallback = "未命名") {
  for (const block of parseMarkdown(source)) {
    if (block.type !== "header") continue;
    const text = stripHtml(block.data?.text);
    if (text) return text;
  }
  const first = String(source || "").split("\n").map((line) => line.trim()).find(Boolean);
  return first ? first.replace(/^#+\s*/, "").slice(0, 80) : fallback;
}

/** 编辑器从正文第一个标题取文章名，指定标题时要写进正文 */
export function withTitle(doc, title) {
  const blocks = [...doc.blocks];
  const header = { type: "header", data: { text: escapeHtml(title), level: 1 } };
  const first = blocks[0];
  if (first?.type === "header" && Number(first.data?.level) === 1) blocks[0] = { ...first, data: { ...first.data, text: header.data.text } };
  else blocks.unshift(header);
  return { ...doc, blocks };
}

function inlineToMarkdown(html) {
  let out = String(html || "");
  out = out.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n");
  out = out.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, "`$1`");
  out = out.replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1>/gi, "**$2**");
  out = out.replace(/<(i|em)\b[^>]*>([\s\S]*?)<\/\1>/gi, "*$2*");
  out = out.replace(/<(s|strike|del)\b[^>]*>([\s\S]*?)<\/\1>/gi, "~~$2~~");
  out = out.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)");
  return decodeHtml(out.replace(/<[^>]+>/g, "")).trim();
}

function listToMarkdown(items, ordered, depth) {
  const lines = [];
  items.forEach((item, index) => {
    const row = item && typeof item === "object" ? item : { content: String(item ?? "") };
    const text = inlineToMarkdown(row.content ?? row.text ?? "").replace(/\n/g, `\n${"  ".repeat(depth + 1)}`);
    if (text) lines.push(`${"  ".repeat(depth)}${ordered ? `${index + 1}.` : "-"} ${text}`);
    if (Array.isArray(row.items) && row.items.length) lines.push(...listToMarkdown(row.items, ordered, depth + 1));
  });
  return lines;
}

function blocksToMarkdown(blocks) {
  const parts = [];
  for (const block of Array.isArray(blocks) ? blocks : []) {
    const data = block?.data ?? {};
    switch (block?.type) {
      case "header": {
        const level = Math.min(6, Math.max(1, Number(data.level) || 2));
        const text = inlineToMarkdown(data.text);
        if (text) parts.push(`${"#".repeat(level)} ${text}`);
        break;
      }
      case "paragraph": {
        const text = inlineToMarkdown(data.text);
        if (text) parts.push(text);
        break;
      }
      case "list": {
        const lines = listToMarkdown(Array.isArray(data.items) ? data.items : [], data.style === "ordered", 0);
        if (lines.length) parts.push(lines.join("\n"));
        break;
      }
      case "quote": {
        const text = inlineToMarkdown(data.text);
        if (text) parts.push(text.split("\n").map((line) => `> ${line}`).join("\n"));
        break;
      }
      case "code": {
        const code = String(data.code ?? "").replace(/\n$/, "");
        if (!code.trim()) break;
        const language = data.language && data.language !== "plain" ? data.language : "";
        const longest = Math.max(2, ...(code.match(/`{3,}/g) ?? []).map((run) => run.length));
        const fence = "`".repeat(longest + 1);
        parts.push(`${fence}${language}\n${code}\n${fence}`);
        break;
      }
      case "table": {
        const rows = Array.isArray(data.content) ? data.content : [];
        if (!rows.length) break;
        const width = Math.max(1, ...rows.map((row) => row.length));
        const cells = (row) =>
          Array.from({ length: width }, (_, index) => inlineToMarkdown(row[index] ?? "").replace(/\n/g, " ").replace(/\|/g, "\\|"));
        const line = (values) => `| ${values.join(" | ")} |`;
        const table = [line(cells(rows[0])), line(Array(width).fill("---")), ...rows.slice(1).map((row) => line(cells(row)))].join("\n");
        const widths = Array.isArray(data.widths) ? data.widths.map(Number).filter((item) => Number.isFinite(item) && item > 0) : [];
        parts.push(widths.length === width ? `${table}\n<!-- table-widths: ${widths.map((item) => Math.round(item * 100) / 100).join(" ")} -->` : table);
        break;
      }
      case "toggle": {
        const body = blocksToMarkdown(data.blocks);
        parts.push(`<details${data.open ? " open" : ""}>\n<summary>${inlineToMarkdown(data.summary)}</summary>\n${body ? `\n${body}\n\n` : ""}</details>`);
        break;
      }
      case "image": {
        const url = String(data.file?.url || data.url || "");
        const caption = stripHtml(data.caption ?? data.name ?? "");
        if (/^https?:\/\//i.test(url)) parts.push(`![${caption}](${url})`);
        else if (caption) parts.push(caption);
        break;
      }
      case "todo": {
        const lines = (Array.isArray(data.items) ? data.items : [])
          .map((item) => {
            const text = stripHtml(item?.text);
            const done = item?.status === "done" || (!item?.status && item?.done);
            return text ? `- [${done ? "x" : " "}] ${text}` : "";
          })
          .filter(Boolean);
        if (lines.length) parts.push(lines.join("\n"));
        break;
      }
      case "delimiter":
        parts.push("---");
        break;
      case "pageLink": {
        const title = String(data.title || "").replace(/\s+/g, " ").trim() || "子页面";
        const id = String(data.pageId || data.slug || "").trim();
        parts.push(id ? `[${title}](wiki:${id})` : title);
        break;
      }
      default: {
        const text = stripHtml(data.text ?? data.title ?? data.name ?? "");
        if (text) parts.push(text);
      }
    }
  }
  return parts.join("\n\n").trim();
}

export function documentToMarkdown(body) {
  return blocksToMarkdown(body?.blocks);
}

/** 旧版保存时把子页面链接写成了普通段落，这里还原成子页面块 */
function restoreLegacyLinks(block, children) {
  if (block?.type !== "paragraph") return [block];
  const lines = stripHtml(block.data?.text).split("\n").map((line) => line.trim()).filter(Boolean);
  const links = lines.map(parsePageLink);
  if (!links.length || !links.every((link) => link && children.has(link.data.pageId))) return [block];
  return links.map((link, index) => (index === 0 && block.id ? { ...link, id: block.id } : link));
}

/** 让正文里的子页面块和目录树里的直接子页面一致：还原旧链接、更新标题、补上缺失的链接 */
export function withChildLinks(body, children) {
  const byId = new Map(children.map((child) => [child.id, child.title]));
  const source = Array.isArray(body?.blocks) ? body.blocks : [];
  const seen = new Set();
  let changed = false;
  const visit = (blocks) =>
    blocks.flatMap((original) => {
      const restored = restoreLegacyLinks(original, byId);
      if (restored.length !== 1 || restored[0] !== original) changed = true;
      return restored.map((block) => {
        if (block?.type === "toggle" && Array.isArray(block.data?.blocks)) {
          const inner = visit(block.data.blocks);
          return inner.some((item, index) => item !== block.data.blocks[index]) ? { ...block, data: { ...block.data, blocks: inner } } : block;
        }
        if (block?.type !== "pageLink") return block;
        const id = String(block.data?.pageId || block.data?.slug || "");
        seen.add(id);
        const title = byId.get(id);
        if (!title || block.data?.title === title) return block;
        changed = true;
        return { ...block, data: { ...block.data, title } };
      });
    });
  const blocks = visit(source);
  for (const child of children) {
    if (seen.has(child.id)) continue;
    seen.add(child.id);
    blocks.push(pageLinkBlock(child.id, child.title));
    changed = true;
  }
  return changed ? { ...body, blocks } : body;
}

const ROUND_TRIP = new Set(["header", "paragraph", "list", "quote", "code", "table", "toggle", "image", "delimiter", "pageLink"]);

/** 转成 Markdown 再存回去会丢失的块类型 */
export function lossyBlocks(body) {
  const found = new Set();
  const visit = (blocks) => {
    for (const block of Array.isArray(blocks) ? blocks : []) {
      if (!ROUND_TRIP.has(block?.type)) found.add(String(block?.type || "unknown"));
      if (block?.type === "image" && !/^https?:\/\//i.test(String(block.data?.file?.url || block.data?.url || ""))) found.add("image");
      if (block?.type === "toggle") visit(block.data?.blocks);
    }
  };
  visit(body?.blocks);
  return [...found];
}

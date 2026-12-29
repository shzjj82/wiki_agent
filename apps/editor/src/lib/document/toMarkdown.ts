import type { EditorJsDocument } from "@myblog/shared";
import { t } from "@/i18n";
import { parseInline, stripTags, type ListItem } from "./inline";
import { normalizeWidths, widthsComment } from "./tableWidths";

/** 纯文本里可能被当成 Markdown 语法的字符，按需转义 */
function escapeMd(text: string): string {
  return text.replace(/([\\`*_[\]#])/g, "\\$1");
}

function wrapMarks(text: string, marks: { bold?: boolean; italics?: boolean; strike?: boolean; underline?: boolean }): string {
  let out = text;
  if (marks.strike) {
    out = `~~${out}~~`;
  }
  if (marks.italics) {
    out = `*${out}*`;
  }
  if (marks.bold) {
    out = `**${out}**`;
  }
  if (marks.underline) {
    out = `<u>${out}</u>`;
  }
  return out;
}

/** 编辑器行内 HTML → Markdown（加粗 / 斜体 / 删除线 / 链接） */
export function inlineToMarkdown(html: string): string {
  const parts = parseInline(html);
  if (!parts.length) {
    return "";
  }
  let out = "";
  for (const part of parts) {
    if (part.kind === "break") {
      out += "  \n";
      continue;
    }
    if (part.kind === "link") {
      const label = wrapMarks(escapeMd(part.text), part);
      out += `[${label}](${part.href})`;
      continue;
    }
    out += wrapMarks(escapeMd(part.text), part);
  }
  return out;
}

function listMarkdown(style: string, items: ListItem[], depth = 0): string[] {
  const pad = "  ".repeat(depth);
  const lines: string[] = [];
  items.forEach((item, index) => {
    const body = inlineToMarkdown(String(item.content ?? ""));
    if (style === "checklist" || style === "ordered" || style === "unordered") {
      let marker: string;
      if (style === "checklist") {
        marker = item.meta?.checked ? "- [x]" : "- [ ]";
      } else if (style === "ordered") {
        marker = `${index + 1}.`;
      } else {
        marker = "-";
      }
      lines.push(`${pad}${marker} ${body}`.trimEnd());
    }
    if (item.items?.length) {
      lines.push(...listMarkdown(style, item.items, depth + 1));
    }
  });
  return lines;
}

function tableMarkdown(data: Record<string, unknown>): string[] {
  const rows = (data.content as string[][] | undefined) ?? [];
  if (!rows.length) {
    return [];
  }
  const width = Math.max(...rows.map((row) => row.length), 1);
  const cells = (row: string[]) =>
    Array.from({ length: width }, (_, col) => inlineToMarkdown(String(row[col] ?? "")).replace(/\|/g, "\\|"));
  const head = Boolean(data.withHeadings);
  const lines: string[] = [];
  if (head) {
    const first = cells(rows[0] ?? []);
    lines.push(`| ${first.join(" | ")} |`);
    lines.push(`| ${first.map(() => "---").join(" | ")} |`);
    for (const row of rows.slice(1)) {
      lines.push(`| ${cells(row).join(" | ")} |`);
    }
  } else {
    const first = cells(rows[0] ?? []);
    lines.push(`| ${first.join(" | ")} |`);
    lines.push(`| ${first.map(() => "---").join(" | ")} |`);
    for (const row of rows.slice(1)) {
      lines.push(`| ${cells(row).join(" | ")} |`);
    }
  }
  const widths = normalizeWidths(data.widths, width);
  if (widths) {
    lines.push(widthsComment(widths));
  }
  return lines;
}

function blocksToMarkdown(blocks: EditorJsDocument["blocks"]): string[] {
  const chunks: string[] = [];
  for (const block of blocks ?? []) {
    const data = (block.data ?? {}) as Record<string, unknown>;
    switch (block.type) {
      case "header": {
        const level = Math.min(4, Math.max(1, Number(data.level) || 1));
        const text = inlineToMarkdown(String(data.text ?? "")).trim();
        if (text) {
          chunks.push(`${"#".repeat(level)} ${text}`);
        }
        break;
      }
      case "paragraph": {
        const text = inlineToMarkdown(String(data.text ?? "")).trimEnd();
        chunks.push(text);
        break;
      }
      case "list": {
        const style = String(data.style ?? "unordered");
        const items = (data.items as ListItem[] | undefined) ?? [];
        const lines = listMarkdown(style === "ordered" ? "ordered" : style === "checklist" ? "checklist" : "unordered", items);
        if (lines.length) {
          chunks.push(lines.join("\n"));
        }
        break;
      }
      case "quote": {
        const body = inlineToMarkdown(String(data.text ?? ""))
          .split(/\n/)
          .map((line) => `> ${line}`)
          .join("\n");
        const caption = data.caption ? stripTags(String(data.caption)).trim() : "";
        chunks.push(caption ? `${body}\n>\n> — ${caption}` : body);
        break;
      }
      case "delimiter":
        chunks.push("---");
        break;
      case "code": {
        const code = String(data.code ?? "").replace(/\r\n/g, "\n");
        if (!code.trim()) {
          break;
        }
        const language = String(data.language ?? "");
        const fence = language && language !== "plain" ? language : "";
        chunks.push(`\`\`\`${fence}\n${code.replace(/\n$/, "")}\n\`\`\``);
        break;
      }
      case "table": {
        const lines = tableMarkdown(data);
        if (lines.length) {
          chunks.push(lines.join("\n"));
        }
        break;
      }
      case "pageLink": {
        const title = String(data.title ?? "").trim() || t("common.subpage");
        chunks.push(`[${escapeMd(title)}](#)`);
        break;
      }
      case "attachment": {
        const name = String(data.name ?? "").trim();
        if (name) {
          chunks.push(`[${escapeMd(name)}](#)`);
        }
        break;
      }
      case "todo": {
        const todos =
          (data.items as { text?: string; status?: string; done?: boolean; start?: string; end?: string }[] | undefined) ?? [];
        const lines: string[] = [];
        for (const item of todos) {
          const done = item.status === "done" || (!item.status && item.done);
          const cancelled = item.status === "cancelled";
          const mark = done ? "- [x]" : cancelled ? "- [ ]" : "- [ ]";
          const dates = [item.start, item.end].filter(Boolean).join(" → ");
          const text = String(item.text ?? "").trim();
          const line = `${mark} ${text}${dates ? ` (${dates})` : ""}${cancelled ? " ~~cancelled~~" : ""}`.trimEnd();
          if (text || dates) {
            lines.push(line);
          }
        }
        if (lines.length) {
          chunks.push(lines.join("\n"));
        }
        break;
      }
      case "image": {
        const file = data.file as { url?: string } | undefined;
        const url = String(file?.url ?? data.url ?? "").trim();
        const caption = stripTags(String(data.caption ?? data.name ?? "")).trim();
        if (url && /^https?:\/\//i.test(url)) {
          chunks.push(`![${escapeMd(caption)}](${url})`);
        } else if (caption) {
          chunks.push(escapeMd(caption));
        }
        break;
      }
      case "toggle": {
        const summary = inlineToMarkdown(String(data.summary ?? "")).trim();
        const nested = Array.isArray(data.blocks) ? (data.blocks as EditorJsDocument["blocks"]) : [];
        const body = blocksToMarkdown(nested).join("\n\n").trim();
        const open = data.open ? " open" : "";
        chunks.push(`<details${open}>\n<summary>${summary}</summary>${body ? `\n\n${body}\n` : "\n"}</details>`);
        break;
      }
      default:
        break;
    }
  }
  return chunks;
}

/** Editor.js 文档 → Markdown 源文 */
export function documentToMarkdown(doc: EditorJsDocument): string {
  const chunks = blocksToMarkdown(doc.blocks ?? []);
  return chunks.join("\n\n").replace(/\n{3,}/g, "\n\n").trim() + (chunks.length ? "\n" : "");
}

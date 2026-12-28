import {
  escapeHtml,
  parseBlocks,
  renderInline,
  type Block,
  type ListNode,
} from "@/lib/document/markdown";

export { blocksToPreviewMarkdown, markdownToEditorBlocks } from "@/lib/document/markdown";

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
    case "details": {
      const summary = renderInline(block.summary);
      const body = block.blocks.map(blockToHtml).join("");
      return `<details class="md-details"${block.open ? " open" : ""}><summary>${summary}</summary>${body}</details>`;
    }
    default:
      return "";
  }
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

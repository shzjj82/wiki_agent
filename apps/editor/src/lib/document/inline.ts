export type ListItem = { content?: string; meta?: { checked?: boolean }; items?: ListItem[] };

export type InlineMarks = { bold?: boolean; italics?: boolean; underline?: boolean; strike?: boolean; color?: string; background?: string };

export type InlinePart =
  | ({ kind: "text"; text: string } & InlineMarks)
  | { kind: "break" }
  | ({ kind: "link"; text: string; href: string } & InlineMarks);

export function stripTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .trim();
}

/** 把编辑器里残留的简单 HTML（b/i/u/s/a/br）拆成文本片段 */
export function parseInline(html: string): InlinePart[] {
  const root = new DOMParser().parseFromString(`<div>${html || ""}</div>`, "text/html").body.firstElementChild;
  if (!root) {
    return [];
  }
  const parts: InlinePart[] = [];

  const walk = (node: Node, marks: Required<Pick<InlineMarks, "bold" | "italics" | "underline" | "strike">> & Pick<InlineMarks, "color" | "background">) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").replace(/\u00a0/g, " ");
      if (text) {
        parts.push({ kind: "text", text, ...marks });
      }
      return;
    }
    if (!(node instanceof HTMLElement)) {
      return;
    }
    if (node.tagName === "BR") {
      parts.push({ kind: "break" });
      return;
    }
    const next = {
      bold: marks.bold || node.tagName === "B" || node.tagName === "STRONG",
      italics: marks.italics || node.tagName === "I" || node.tagName === "EM",
      underline: marks.underline || node.tagName === "U",
      strike: marks.strike || node.tagName === "S" || node.tagName === "STRIKE" || node.tagName === "DEL",
      color: readPaint(node, "color") ?? marks.color,
      background: readPaint(node, "background") ?? marks.background,
    };
    if (node.tagName === "A") {
      const href = node.getAttribute("href")?.trim() ?? "";
      const text = (node.textContent ?? "").replace(/\u00a0/g, " ").trim() || href;
      if (href && /^https?:|^mailto:/i.test(href) && text) {
        parts.push({ kind: "link", text, href, ...next });
        return;
      }
    }
    node.childNodes.forEach((child) => walk(child, next));
  };

  root.childNodes.forEach((child) => walk(child, { bold: false, italics: false, underline: false, strike: false }));
  return parts;
}

function readPaint(node: HTMLElement, kind: "color" | "background"): string | undefined {
  const raw = kind === "color" && node.tagName === "FONT" ? node.getAttribute("color") : kind === "color" ? node.style.color : node.style.backgroundColor;
  return cssColor(raw);
}

/** 把 #rgb、#rrggbb、rgb() 收成 #rrggbb。透明色丢掉。 */
export function cssColor(raw: string | null | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const text = raw.trim().toLowerCase();
  if (!text || text === "transparent" || text === "inherit") {
    return undefined;
  }
  if (/^#[0-9a-f]{6}$/.test(text)) {
    return text;
  }
  if (/^#[0-9a-f]{3}$/.test(text)) {
    return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
  }
  const rgb = text.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/);
  if (!rgb || (rgb[4] !== undefined && Number(rgb[4]) === 0)) {
    return undefined;
  }
  return `#${[rgb[1], rgb[2], rgb[3]].map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`;
}

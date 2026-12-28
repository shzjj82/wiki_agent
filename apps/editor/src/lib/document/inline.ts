export type ListItem = { content?: string; meta?: { checked?: boolean }; items?: ListItem[] };

export type InlineMarks = { bold?: boolean; italics?: boolean; underline?: boolean; strike?: boolean; color?: string; background?: string };

/** Editor.js 用 backColor 临时涂上的选区蓝，不是用户设的背景色。 */
export const FAKE_HIGHLIGHT = "#a8d6ff";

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
      const text = (node.textContent ?? "").replace(/[\u200b\ufeff]/g, "").replace(/\u00a0/g, " ");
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
      const text = (node.textContent ?? "").replace(/[\u200b\ufeff]/g, "").replace(/\u00a0/g, " ").trim() || href;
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
  const parsed = cssColor(raw);
  return kind === "background" && parsed === FAKE_HIGHLIGHT ? undefined : parsed;
}

function hexByte(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0");
}

/** 0–255 的整数、小数或百分比。 */
function rgbByte(raw: string): number | undefined {
  const text = raw.trim();
  const percent = text.endsWith("%");
  const n = Number(percent ? text.slice(0, -1) : text);
  if (!Number.isFinite(n)) {
    return undefined;
  }
  return Math.round(Math.min(255, Math.max(0, percent ? (n / 100) * 255 : n)));
}

/** color(srgb) 里的 0–1 或百分比。 */
function srgbByte(raw: string): number | undefined {
  const text = raw.trim();
  if (text.endsWith("%")) {
    return rgbByte(text);
  }
  const n = Number(text);
  if (!Number.isFinite(n)) {
    return undefined;
  }
  return Math.round(Math.min(1, Math.max(0, n)) * 255);
}

function alphaHidden(raw: string | undefined): boolean {
  if (raw === undefined) {
    return false;
  }
  const text = raw.trim();
  const percent = text.endsWith("%");
  const n = Number(percent ? text.slice(0, -1) : text);
  return Number.isFinite(n) && n === 0;
}

function hexFrom(channels: Array<number | undefined>): string | undefined {
  if (channels.some((part) => part === undefined)) {
    return undefined;
  }
  return `#${channels.map((part) => hexByte(part as number)).join("")}`;
}

/** 把 #rgb、#rrggbb、rgb()、color(srgb) 收成 #rrggbb。透明色丢掉。 */
export function cssColor(raw: string | null | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const text = raw.trim().toLowerCase().replace(/\s*!important$/i, "");
  if (!text || text === "transparent" || text === "inherit" || text === "currentcolor") {
    return undefined;
  }
  if (/^#[0-9a-f]{8}$/.test(text)) {
    return text.slice(6) === "00" ? undefined : text.slice(0, 7);
  }
  if (/^#[0-9a-f]{6}$/.test(text)) {
    return text;
  }
  if (/^#[0-9a-f]{4}$/.test(text)) {
    return text[4] === "0" ? undefined : `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
  }
  if (/^#[0-9a-f]{3}$/.test(text)) {
    return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
  }
  const rgb = text.match(/^rgba?\(\s*([0-9.]+%?)\s*(?:,\s*|\s+)([0-9.]+%?)\s*(?:,\s*|\s+)([0-9.]+%?)(?:\s*(?:,|\/)\s*([0-9.]+%?))?\s*\)$/);
  if (rgb) {
    return alphaHidden(rgb[4]) ? undefined : hexFrom([rgbByte(rgb[1] ?? ""), rgbByte(rgb[2] ?? ""), rgbByte(rgb[3] ?? "")]);
  }
  const srgb = text.match(/^color\(\s*srgb\s+([0-9.]+%?)\s+([0-9.]+%?)\s+([0-9.]+%?)(?:\s*\/\s*([0-9.]+%?))?\s*\)$/);
  if (srgb) {
    return alphaHidden(srgb[4]) ? undefined : hexFrom([srgbByte(srgb[1] ?? ""), srgbByte(srgb[2] ?? ""), srgbByte(srgb[3] ?? "")]);
  }
  return undefined;
}

import type { API } from "@editorjs/editorjs";
import { pageTitle, t } from "@/i18n";
import { lucideSvg } from "@/lib/lucideSvg";
import { readRecentPageIds } from "@/store/recentPages";
import { raisePopoverLayer } from "../toolbarAnchor";

export type LinkPage = {
  id: string;
  title: string;
  parentId: string | null;
  updatedAt?: string;
};

export type LinkPageRow = {
  id: string;
  title: string;
  parent: string;
};

export type LinkChoice =
  | { kind: "pages"; pages: LinkPageRow[] }
  | { kind: "url"; label: string; href: string | null }
  | { kind: "empty" };

export type LinkInlineConfig = {
  pages?: () => LinkPage[];
};

const PAGE_LIMIT = 8;

function isMobileSheet() {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
}

function anchorOf(node: Node | null): HTMLAnchorElement | null {
  const host = node instanceof Element ? node : node?.parentElement ?? null;
  return host?.closest("a") ?? null;
}

function editableOf(node: Node | null): HTMLElement | null {
  const host = node instanceof Element ? node : node?.parentElement ?? null;
  return host?.closest<HTMLElement>("[contenteditable='true']") ?? null;
}

function notifyInput(node: Node | null) {
  const host = editableOf(node);
  if (!host) {
    return;
  }
  host.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

/** 像网址的输入走链接行；其余走页面搜索。 */
export function looksLikeUrl(raw: string): boolean {
  const text = raw.trim();
  if (!text || /\s/.test(text)) {
    return false;
  }
  return /^(https?:\/\/|mailto:|www\.)/i.test(text) || /^[\w.-]+\.[a-z]{2,}/i.test(text);
}

/** 不完整的网址返回 null，菜单只提示补全，不把它写成链接。 */
export function completeUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text || /\s/.test(text)) {
    return null;
  }
  if (/^mailto:/i.test(text)) {
    return /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(text) ? text : null;
  }
  let candidate = text;
  if (/^www\./i.test(candidate)) {
    candidate = `https://${candidate}`;
  } else if (!/^https?:\/\//i.test(candidate)) {
    if (/^[\w.-]+\.[a-z]{2,}([/:?#].*)?$/i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    if (!url.hostname.includes(".")) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

export function linkChoices(query: string, pages: LinkPage[], recentIds: string[]): LinkChoice {
  const text = query.trim();
  const parentOf = (id: string | null) => (id ? pages.find((page) => page.id === id)?.title.trim() ?? "" : "");
  const row = (page: LinkPage): LinkPageRow => ({
    id: page.id,
    title: page.title.trim(),
    parent: parentOf(page.parentId),
  });
  if (!text) {
    const byId = new Map(pages.map((page) => [page.id, page]));
    const visited = recentIds.map((id) => byId.get(id)).filter((page): page is LinkPage => Boolean(page));
    const list = (visited.length > 0 ? visited : [...pages].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))).slice(0, PAGE_LIMIT);
    return { kind: "pages", pages: list.map(row) };
  }
  if (looksLikeUrl(text)) {
    return { kind: "url", label: text, href: completeUrl(text) };
  }
  const needle = text.toLowerCase();
  const matched = pages.filter((page) => page.title.toLowerCase().includes(needle)).slice(0, PAGE_LIMIT);
  if (matched.length === 0) {
    return { kind: "empty" };
  }
  return { kind: "pages", pages: matched.map(row) };
}

function writeAnchor(anchor: HTMLAnchorElement, href: string, pageId: string | null) {
  anchor.setAttribute("href", href);
  if (pageId) {
    anchor.setAttribute("data-page-id", pageId);
    anchor.removeAttribute("target");
    anchor.removeAttribute("rel");
    return;
  }
  anchor.removeAttribute("data-page-id");
  anchor.target = "_blank";
  anchor.rel = "noreferrer";
}

function unwrapAnchors(fragment: DocumentFragment) {
  fragment.querySelectorAll("a").forEach((anchor) => {
    anchor.replaceWith(...anchor.childNodes);
  });
}

function unwrapAnchor(anchor: HTMLAnchorElement) {
  const parent = anchor.parentNode;
  if (!parent) {
    return;
  }
  anchor.replaceWith(...anchor.childNodes);
  notifyInput(parent);
}

function removeLink(range: Range) {
  const start = anchorOf(range.startContainer);
  const end = anchorOf(range.endContainer);
  if (start && start === end) {
    unwrapAnchor(start);
    return;
  }
  const root = range.commonAncestorContainer;
  const scope = root instanceof Element ? root : root.parentElement;
  if (!scope) {
    return;
  }
  [...scope.querySelectorAll("a")].filter((anchor) => range.intersectsNode(anchor)).forEach(unwrapAnchor);
}

function applyLink(range: Range, href: string, pageId: string | null) {
  const start = anchorOf(range.startContainer);
  const end = anchorOf(range.endContainer);
  if (start && start === end) {
    writeAnchor(start, href, pageId);
    notifyInput(start);
    return;
  }
  const fragment = range.extractContents();
  unwrapAnchors(fragment);
  const anchor = document.createElement("a");
  writeAnchor(anchor, href, pageId);
  anchor.append(fragment);
  range.insertNode(anchor);
  const selection = document.getSelection();
  if (selection) {
    const next = document.createRange();
    next.selectNodeContents(anchor);
    selection.removeAllRanges();
    selection.addRange(next);
  }
  notifyInput(anchor);
}

/** 划词后的链接：粘贴网址，或从最近访问和搜索结果里选一个页面。 */
export class LinkInlineTool {
  static get isInline() {
    return true;
  }

  static get title() {
    return "Link";
  }

  static get sanitize() {
    return {
      a: {
        href: true,
        target: true,
        rel: true,
        "data-page-id": true,
      },
    };
  }

  private api: API;
  private config: LinkInlineConfig;
  private button: HTMLButtonElement | null = null;
  private panel: HTMLElement | null = null;
  private overlay: HTMLElement | null = null;
  private range: Range | null = null;

  constructor({ api, config }: { api: API; config?: LinkInlineConfig }) {
    this.api = api;
    this.config = config ?? {};
  }

  render() {
    const button = document.createElement("button");
    button.type = "button";
    button.classList.add(this.api.styles.inlineToolButton, "ce-inline-tool--link");
    button.addEventListener("mousedown", (event) => event.preventDefault());
    this.button = button;
    return button;
  }

  surround(range: Range | null) {
    if (this.panel) {
      this.close();
      return;
    }
    if (range && !range.collapsed) {
      this.range = range.cloneRange();
    }
    if (!this.range || this.range.collapsed) {
      return;
    }
    this.open();
  }

  checkState() {
    const selection = document.getSelection();
    const node = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).startContainer : null;
    const active = Boolean(anchorOf(node));
    this.button?.classList.toggle(this.api.styles.inlineToolButtonActive, active);
    return active;
  }

  private pages() {
    return this.config.pages?.() ?? [];
  }

  private open() {
    const button = this.button;
    const saved = this.range;
    if (!button || !saved) {
      return;
    }
    const panel = document.createElement("div");
    panel.className = "ce-link-panel";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "ce-link-input";
    input.placeholder = t("blockEditor.linkPlaceholder");
    input.setAttribute("aria-label", t("blockEditor.linkPlaceholder"));
    const existing = anchorOf(saved.startContainer);
    const current = existing && anchorOf(saved.endContainer) === existing ? existing : null;
    if (current && !current.getAttribute("data-page-id")) {
      input.value = current.getAttribute("href") ?? "";
    }
    const list = document.createElement("div");
    list.className = "ce-link-results";
    const paint = () => {
      list.replaceChildren();
      const choice = linkChoices(input.value, this.pages(), readRecentPageIds());
      if (choice.kind === "pages") {
        if (!input.value.trim() && choice.pages.length > 0) {
          const label = document.createElement("p");
          label.className = "ce-link-label";
          label.textContent = t("blockEditor.linkRecent");
          list.append(label);
        }
        choice.pages.forEach((page) => list.append(this.pageRow(page)));
        if (input.value.trim() && choice.pages.length === 0) {
          list.append(this.emptyNote());
        }
        return;
      }
      if (choice.kind === "url") {
        list.append(this.urlRow(choice.label, choice.href));
        return;
      }
      list.append(this.emptyNote());
    };
    input.addEventListener("input", paint);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        this.close();
        return;
      }
      if (event.key !== "Enter") {
        return;
      }
      event.preventDefault();
      if (!input.value.trim() && current) {
        this.clearLink();
        return;
      }
      const choice = linkChoices(input.value, this.pages(), readRecentPageIds());
      if (choice.kind === "url" && choice.href) {
        this.use(choice.href, null);
        return;
      }
      const query = input.value.trim();
      if (choice.kind === "pages" && query && choice.pages[0]) {
        this.usePage(choice.pages[0]);
      }
    });
    panel.append(input);
    if (current) {
      panel.append(this.removeRow());
    }
    panel.append(list);
    panel.addEventListener("mousedown", (event) => {
      if (event.target === input) {
        return;
      }
      event.preventDefault();
    });
    // 输入框必须留在划词栏里面。焦点一离开，Editor.js 会把格式面板关掉。
    const toolbar = button.closest(".ce-inline-toolbar");
    (toolbar ?? document.body).append(panel);
    paint();
    if (isMobileSheet()) {
      this.mountSheet(panel);
    } else {
      this.place(panel, button);
      this.panel = panel;
      window.setTimeout(() => document.addEventListener("mousedown", this.onOutside, true), 0);
    }
    window.setTimeout(() => input.focus(), 0);
  }

  private pageRow(page: LinkPageRow) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ce-link-row";
    const icon = document.createElement("span");
    icon.className = "ce-link-row__icon";
    icon.innerHTML = lucideSvg("file-text", 18);
    const text = document.createElement("span");
    text.className = "ce-link-row__text";
    const title = document.createElement("span");
    title.className = "ce-link-row__title";
    title.textContent = pageTitle(page.title);
    text.append(title);
    if (page.parent) {
      const parent = document.createElement("span");
      parent.className = "ce-link-row__parent";
      parent.textContent = pageTitle(page.parent);
      text.append(parent);
    }
    button.append(icon, text);
    button.addEventListener("click", () => this.usePage(page));
    return button;
  }

  private urlRow(label: string, href: string | null) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ce-link-row";
    button.disabled = !href;
    const icon = document.createElement("span");
    icon.className = "ce-link-row__icon";
    icon.innerHTML = lucideSvg("globe", 18);
    const text = document.createElement("span");
    text.className = "ce-link-row__text";
    const title = document.createElement("span");
    title.className = "ce-link-row__title";
    title.textContent = label;
    text.append(title);
    if (!href) {
      const hint = document.createElement("span");
      hint.className = "ce-link-row__parent";
      hint.textContent = t("blockEditor.linkFullUrl");
      text.append(hint);
    }
    button.append(icon, text);
    if (href) {
      button.addEventListener("click", () => this.use(href, null));
    }
    return button;
  }

  private emptyNote() {
    const note = document.createElement("p");
    note.className = "ce-link-empty";
    note.textContent = t("blockEditor.linkNoResults");
    return note;
  }

  private removeRow() {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ce-link-row ce-link-row--remove";
    const icon = document.createElement("span");
    icon.className = "ce-link-row__icon";
    icon.innerHTML = lucideSvg("link-2-off", 18);
    const text = document.createElement("span");
    text.className = "ce-link-row__text";
    const title = document.createElement("span");
    title.className = "ce-link-row__title";
    title.textContent = t("blockEditor.linkRemove");
    text.append(title);
    button.append(icon, text);
    button.addEventListener("click", () => this.clearLink());
    return button;
  }

  private clearLink() {
    const range = this.range;
    if (!range || range.collapsed) {
      this.close();
      return;
    }
    removeLink(range);
    this.range = null;
    this.close();
    this.api.inlineToolbar.close();
  }

  private usePage(page: LinkPageRow) {
    this.use(`/app/${encodeURIComponent(page.id)}`, page.id);
  }

  private use(href: string, pageId: string | null) {
    const range = this.range;
    if (!range || range.collapsed) {
      this.close();
      return;
    }
    applyLink(range, href, pageId);
    this.range = null;
    this.close();
    this.api.inlineToolbar.close();
  }

  private place(panel: HTMLElement, button: HTMLButtonElement) {
    const menu = button.closest(".ce-inline-toolbar")?.querySelector<HTMLElement>(".ce-popover--inline:not(.ce-popover--nested) > .ce-popover__container");
    const box = (menu ?? button).getBoundingClientRect();
    const width = 320;
    panel.style.width = `${width}px`;
    const height = panel.offsetHeight;
    const gap = 8;
    const spaceRight = window.innerWidth - box.right - gap;
    const spaceLeft = box.left - gap;
    const left = spaceRight >= width || spaceRight >= spaceLeft ? box.right + gap : box.left - gap - width;
    const overflow = box.top + height - (window.innerHeight - gap);
    const shift = overflow > 0 ? Math.min(overflow, Math.max(0, box.top - gap)) : 0;
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(box.top - shift)}px`;
    raisePopoverLayer(panel);
  }

  private mountSheet(panel: HTMLElement) {
    panel.classList.add("ce-link-panel--sheet");
    const handle = document.createElement("div");
    handle.className = "ce-link-sheet-handle";
    panel.prepend(handle);
    const overlay = document.createElement("button");
    overlay.type = "button";
    overlay.className = "ce-link-sheet-overlay";
    overlay.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      this.close();
    });
    document.body.append(overlay);
    raisePopoverLayer(overlay);
    raisePopoverLayer(panel);
    this.overlay = overlay;
    this.panel = panel;
  }

  private onOutside = (event: MouseEvent) => {
    const target = event.target instanceof Node ? event.target : null;
    if (!target || this.panel?.contains(target) || this.button?.contains(target)) {
      return;
    }
    this.close();
  };

  private close() {
    document.removeEventListener("mousedown", this.onOutside, true);
    this.panel?.remove();
    this.overlay?.remove();
    this.panel = null;
    this.overlay = null;
  }
}

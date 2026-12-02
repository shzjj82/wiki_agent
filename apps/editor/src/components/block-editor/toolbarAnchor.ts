import { t } from "@/i18n";
import { lucideSvg } from "@/lib/lucideSvg";
import { menuIcons } from "./menuIcons";

function caretBlock(holder: HTMLElement): HTMLElement | null {
  const node = document.getSelection()?.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  const block = element?.closest<HTMLElement>(".ce-block");
  return block && holder.contains(block) ? block : null;
}

function visibleText(node: Node): string {
  return (node.textContent ?? "").replace(/[\u200b\ufeff]/g, "").trim();
}

/** 有文字时取第一行字形盒子。 */
function textLineBox(host: HTMLElement): DOMRect | null {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node && !visibleText(node)) {
    node = walker.nextNode();
  }
  if (!node?.textContent) {
    return null;
  }
  const range = document.createRange();
  range.setStart(node, 0);
  range.setEnd(node, node.textContent.length);
  const rect = range.getClientRects()[0];
  return rect && rect.height > 0 ? rect : null;
}

/**
 * 空行没有字形，按同一套行高把盒子放进内边距之后。
 * 这样中心和有文字时的第一行重合，而不是贴着含 padding 的盒子顶部。
 */
function emptyTextLineBox(host: HTMLElement): DOMRect | null {
  const rect = host.getBoundingClientRect();
  if (rect.height <= 0) {
    return null;
  }
  const style = getComputedStyle(host);
  const fontSize = Number.parseFloat(style.fontSize) || 16;
  const parsedLine = Number.parseFloat(style.lineHeight);
  const lineHeight = Number.isFinite(parsedLine) ? parsedLine : fontSize * 1.4;
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  const borderTop = Number.parseFloat(style.borderTopWidth) || 0;
  return new DOMRect(rect.x, rect.y + borderTop + paddingTop, rect.width, lineHeight);
}

/** 待办块较高，手柄对齐顶部标签行，而不是整块垂直居中。 */
function todoHeadBox(block: HTMLElement): DOMRect | null {
  const head = block.querySelector<HTMLElement>(".cdx-todo__head");
  if (!head) {
    return null;
  }
  const rect = head.getBoundingClientRect();
  return rect.height > 0 ? rect : null;
}

/** 代码块可能很长，移动手柄对齐顶栏，停在卡片左上角。 */
function codeHeadBox(block: HTMLElement): DOMRect | null {
  const head = block.querySelector<HTMLElement>(".cdx-code__top");
  if (!head) {
    return null;
  }
  const rect = head.getBoundingClientRect();
  return rect.height > 0 ? rect : null;
}

/** 第一行文字的实际盒子。没有文字时仍按这一行的中心对齐；图片等内容则对齐整块中心。 */
function firstLineBox(block: HTMLElement): DOMRect | null {
  const todo = todoHeadBox(block);
  if (todo) {
    return todo;
  }
  const code = codeHeadBox(block);
  if (code) {
    return code;
  }
  const editable = block.querySelector<HTMLElement>("[contenteditable='true']");
  if (editable) {
    return textLineBox(editable) ?? emptyTextLineBox(editable);
  }
  const host = block.querySelector<HTMLElement>(".ce-block__content");
  if (!host) {
    return null;
  }
  const rect = host.getBoundingClientRect();
  return rect.height > 0 ? rect : null;
}

const BLOCK_ICONS: Record<string, string> = {
  T: menuIcons.text,
  H1: menuIcons.h1,
  H2: menuIcons.h2,
  H3: menuIcons.h3,
  H4: menuIcons.h4,
  ul: menuIcons.ul,
  ol: menuIcons.ol,
  todo: menuIcons.todo,
  quote: menuIcons.quote,
  line: menuIcons.line,
  code: menuIcons.code,
  table: menuIcons.table,
  image: menuIcons.image,
  file: menuIcons.file,
  page: menuIcons.page,
  ai: menuIcons.ai,
  video: lucideSvg("video", 16),
};

export function blockIconKey(block: HTMLElement): string {
  const header = block.querySelector("h1.ce-header, h2.ce-header, h3.ce-header, h4.ce-header");
  if (header) {
    if (header.tagName === "H1") {
      return "H1";
    }
    if (header.tagName === "H2") {
      return "H2";
    }
    if (header.tagName === "H4") {
      return "H4";
    }
    return "H3";
  }
  if (block.querySelector(".cdx-list-ordered")) {
    return "ol";
  }
  if (block.querySelector(".cdx-todo, .cdx-list-checklist")) {
    return "todo";
  }
  if (block.querySelector(".cdx-list")) {
    return "ul";
  }
  if (block.querySelector(".cdx-quote")) {
    return "quote";
  }
  if (block.querySelector(".cdx-code")) {
    return "code";
  }
  if (block.querySelector(".ce-delimiter")) {
    return "line";
  }
  if (block.querySelector(".tc-wrap, .tc-table")) {
    return "table";
  }
  if (block.querySelector(".cdx-image:not(.is-empty)")) {
    return "image";
  }
  if (block.querySelector(".cdx-attachment")) {
    return "file";
  }
  if (block.querySelector(".cdx-page-link")) {
    return "page";
  }
  if (block.querySelector(".cdx-video")) {
    return "video";
  }
  return "T";
}

/** 加号换成当前块的图标，点击行为仍是打开块菜单。移动端底栏已经铺开了样式图标，这里不再费劲换。 */
function showBlockIcon(holder: HTMLElement, block: HTMLElement) {
  if (window.matchMedia("(max-width: 767px)").matches) {
    return;
  }
  const plus = holder.querySelector<HTMLElement>(".ce-toolbar__plus");
  if (!plus) {
    return;
  }
  const key = blockIconKey(block);
  if (plus.querySelector("svg")?.getAttribute("data-block-icon") === key) {
    return;
  }
  const svg = BLOCK_ICONS[key] ?? BLOCK_ICONS.T;
  plus.innerHTML = svg.replace("<svg ", `<svg data-block-icon="${key}" `);
}

/** 把加号和拖拽手柄的中心，对齐到当前块第一行文字的中心。 */
function placeToolbar(holder: HTMLElement, block: HTMLElement) {
  const root = holder.querySelector<HTMLElement>(".codex-editor");
  const toolbar = holder.querySelector<HTMLElement>(".ce-toolbar");
  const actions = toolbar?.querySelector<HTMLElement>(".ce-toolbar__actions");
  if (!root || !toolbar || !actions || !toolbar.classList.contains("ce-toolbar--opened") || !block.isConnected) {
    return;
  }
  showBlockIcon(holder, block);
  const line = firstLineBox(block);
  if (!line) {
    return;
  }
  const button = actions.getBoundingClientRect();
  if (button.height <= 0) {
    return;
  }
  const delta = line.top + line.height / 2 - (button.top + button.height / 2);
  if (Math.abs(delta) < 1) {
    return;
  }
  const current = Number.parseFloat(toolbar.style.top);
  const base = Number.isFinite(current) ? current : toolbar.getBoundingClientRect().top - root.getBoundingClientRect().top;
  toolbar.style.top = `${Math.round(base + delta)}px`;
}

export function bindToolbarAnchor(holder: HTMLElement): () => void {
  let pointerBlock: HTMLElement | null = null;
  let frame = 0;

  const align = () => {
    frame = 0;
    const block = pointerBlock?.isConnected ? pointerBlock : caretBlock(holder);
    if (block) {
      placeToolbar(holder, block);
    }
  };
  const schedule = () => {
    if (frame) {
      return;
    }
    frame = window.requestAnimationFrame(align);
  };

  const onMove = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const block = target?.closest<HTMLElement>(".ce-block");
    if (block && holder.contains(block)) {
      pointerBlock = block;
    }
    schedule();
  };
  const onLeave = (event: MouseEvent) => {
    const next = event.relatedTarget;
    if (next instanceof Node && holder.contains(next)) {
      return;
    }
    pointerBlock = null;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "Enter" || event.key === "Backspace" || event.key === "Delete") {
      pointerBlock = null;
    }
  };
  const onKeyUp = () => {
    schedule();
  };

  holder.addEventListener("mousemove", onMove);
  holder.addEventListener("mouseleave", onLeave);
  holder.addEventListener("keydown", onKeyDown);
  holder.addEventListener("keyup", onKeyUp);

  const toolbar = holder.querySelector(".ce-toolbar");
  const observer = new MutationObserver(schedule);
  const observe = (node: Element) => observer.observe(node, { attributes: true, attributeFilter: ["style", "class"] });
  if (toolbar) {
    observe(toolbar);
  }
  const wait = new MutationObserver(() => {
    const node = holder.querySelector(".ce-toolbar");
    if (!node) {
      return;
    }
    observe(node);
    wait.disconnect();
  });
  if (!toolbar) {
    wait.observe(holder, { childList: true, subtree: true });
  }

  return () => {
    if (frame) {
      window.cancelAnimationFrame(frame);
    }
    observer.disconnect();
    wait.disconnect();
    holder.removeEventListener("mousemove", onMove);
    holder.removeEventListener("mouseleave", onLeave);
    holder.removeEventListener("keydown", onKeyDown);
    holder.removeEventListener("keyup", onKeyUp);
  };
}

const STYLE_LABEL: Record<string, "blockEditor.styleText" | "blockEditor.styleH1" | "blockEditor.styleH2" | "blockEditor.styleH3" | "blockEditor.styleH4" | "blockEditor.styleBullet" | "blockEditor.styleNumbered" | "blockEditor.styleTodo" | "blockEditor.styleQuote" | "blockEditor.styleCode"> = {
  T: "blockEditor.styleText",
  H1: "blockEditor.styleH1",
  H2: "blockEditor.styleH2",
  H3: "blockEditor.styleH3",
  H4: "blockEditor.styleH4",
  ul: "blockEditor.styleBullet",
  ol: "blockEditor.styleNumbered",
  todo: "blockEditor.styleTodo",
  quote: "blockEditor.styleQuote",
  code: "blockEditor.styleCode",
};

function ensureLabel(host: HTMLElement, className: string, text: string, before?: Element | null) {
  let label = host.querySelector<HTMLElement>(`.${className}`);
  if (!label) {
    label = document.createElement("span");
    label.className = className;
    if (before) {
      host.insertBefore(label, before);
    } else {
      host.append(label);
    }
  }
  if (label.textContent !== text) {
    label.textContent = text;
  }
}

/**
 * 当前块的样式名。转换菜单一打开，焦点会进搜索框，标题块不再是 focused，
 * 这时不能退回「普通文本」，要沿用打开前认出来的样式。
 */
export function resolveStyleKey(holder: HTMLElement, bar: HTMLElement): string {
  const block =
    holder.querySelector<HTMLElement>(".ce-block--focused") ??
    holder.querySelector<HTMLElement>(".ce-block--selected") ??
    caretBlock(holder);
  if (block) {
    const key = blockIconKey(block);
    bar.dataset.styleKey = key;
    return key;
  }
  if (bar.querySelector(".ce-popover--nested") && bar.dataset.styleKey) {
    return bar.dataset.styleKey;
  }
  return "T";
}

/** 划词菜单按参考图分层：第一行是当前样式，接着是格式按钮，再是评论和 AI。 */
function dressInlineToolbar(holder: HTMLElement) {
  const bar = holder.querySelector<HTMLElement>(".ce-inline-toolbar");
  const popover = bar?.querySelector<HTMLElement>(".ce-popover--inline:not(.ce-popover--nested)");
  const style = bar?.querySelector<HTMLElement>('[data-item-name="convert-to"]');
  if (!bar || !popover || !style) {
    syncFormatOverlay(null, false);
    syncConvertOverlay(null, false);
    return;
  }
  const key = resolveStyleKey(holder, bar);
  ensureLabel(style, "ce-style-label", t(STYLE_LABEL[key] ?? "blockEditor.styleText"), style.querySelector(".ce-popover-item__icon--chevron-right"));
  paintToolbarIcons(bar);
  const comment = bar.querySelector<HTMLElement>(".ce-inline-tool--comment");
  if (comment) {
    ensureLabel(comment, "ce-style-label", t("comment.add"));
  }
  const mobile = isMobileSheet();
  pinFormatSheet(bar, mobile);
  syncFormatOverlay(bar, mobile);
  placeConvertMenu(popover);
}

/** 划词菜单里的粗体、斜体、链接是 Editor.js 自带图形。界面其余图标都是 Lucide，这里换成同一套。 */
function paintToolbarIcons(bar: HTMLElement) {
  const link = bar.querySelector(".ce-inline-tool--link");
  paintLucide(link, link?.classList.contains("ce-inline-tool--unlink") ? "link-2-off" : "link", 18);
  paintLucide(bar.querySelector('[data-item-name="bold"] .ce-popover-item__icon'), "bold", 18);
  paintLucide(bar.querySelector(".ce-inline-tool--italic"), "italic", 18);
  paintLucide(bar.querySelector('[data-item-name="convert-to"] .ce-popover-item__icon--chevron-right'), "chevron-right", 16);
}

function paintLucide(host: Element | null, name: Parameters<typeof lucideSvg>[0], size: number) {
  if (!host) {
    return;
  }
  const current = host.querySelector("svg");
  if (current?.getAttribute("data-icon") === name) {
    return;
  }
  const holder = document.createElement("div");
  holder.innerHTML = lucideSvg(name, size);
  const svg = holder.querySelector("svg");
  if (!svg) {
    return;
  }
  svg.setAttribute("data-icon", name);
  if (current) {
    current.replaceWith(svg);
    return;
  }
  host.append(svg);
}

const CONVERT_MENU_GAP = 8;
const CONVERT_MENU_WIDTH = 268;

let popoverLayer = 90;
let closeInlineToolbar: (() => void) | null = null;

function isMobileSheet(): boolean {
  return window.matchMedia?.("(max-width: 767px)").matches ?? false;
}

/** 键盘把可视区顶上去时，sheet 贴在键盘上沿，而不是藏在键盘后面。 */
function keyboardGap(): number {
  const viewport = window.visualViewport;
  if (!viewport) {
    return 0;
  }
  return Math.max(0, Math.round(window.innerHeight - (viewport.offsetTop + viewport.height)));
}

/** 后打开的弹层盖住先打开的。颜色面板和「普通文本」菜单共用这一层。 */
export function raisePopoverLayer(node: HTMLElement) {
  popoverLayer += 1;
  node.style.zIndex = String(popoverLayer);
}

/** 手机划词：整条格式栏钉在屏幕底，盖过 Editor.js 写在节点上的 left/top。 */
function pinFormatSheet(bar: HTMLElement, on: boolean) {
  if (!on) {
    bar.style.removeProperty("bottom");
    return;
  }
  bar.style.setProperty("bottom", `${keyboardGap()}px`, "important");
  bar.style.setProperty("top", "auto", "important");
  bar.style.setProperty("left", "0", "important");
  bar.style.setProperty("right", "0", "important");
  bar.style.setProperty("width", "100%", "important");
}

/** 点遮罩关掉划词栏，选区还留着。 */
function syncFormatOverlay(toolbar: HTMLElement | null, open: boolean) {
  const current = document.querySelector<HTMLElement>(".ce-format-sheet-overlay");
  if (!open || !toolbar) {
    current?.remove();
    return;
  }
  if (current) {
    return;
  }
  const overlay = document.createElement("button");
  overlay.type = "button";
  overlay.className = "ce-format-sheet-overlay";
  overlay.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    closeInlineToolbar?.();
  });
  toolbar.parentElement?.insertBefore(overlay, toolbar);
}

/** 手机上「普通文本」不再贴在划词栏旁边，改成盖住页面的底部弹层。菜单收起时把遮罩一起拿掉。 */
function syncConvertOverlay(toolbar: HTMLElement | null, open: boolean) {
  const current = document.querySelector<HTMLElement>(".ce-convert-sheet-overlay");
  if (!open || !toolbar) {
    current?.remove();
    return;
  }
  if (current) {
    return;
  }
  const overlay = document.createElement("button");
  overlay.type = "button";
  overlay.className = "ce-convert-sheet-overlay";
  overlay.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    toolbar.querySelector<HTMLElement>('[data-item-name="convert-to"]')?.click();
  });
  toolbar.parentElement?.insertBefore(overlay, toolbar);
}

/** 转换菜单跟在样式面板旁边。右边放不下就改到左边，底下放不下就往上挪。手机上改成底部弹层。 */
function placeConvertMenu(popover: HTMLElement) {
  const panel = popover.querySelector<HTMLElement>(":scope > .ce-popover__container");
  const menu = popover.querySelector<HTMLElement>(":scope > .ce-popover--nested > .ce-popover__container");
  const toolbar = popover.closest<HTMLElement>(".ce-inline-toolbar");
  if (!panel || !menu) {
    syncConvertOverlay(toolbar, false);
    return;
  }
  if (isMobileSheet()) {
    menu.classList.add("ce-convert-sheet");
    menu.style.top = "auto";
    menu.style.left = "0";
    menu.style.right = "0";
    menu.style.bottom = "0";
    menu.style.width = "100%";
    syncConvertOverlay(toolbar, true);
    return;
  }
  menu.classList.remove("ce-convert-sheet");
  menu.style.right = "";
  menu.style.bottom = "";
  menu.style.width = "";
  syncConvertOverlay(toolbar, false);
  const panelBox = panel.getBoundingClientRect();
  const menuWidth = menu.offsetWidth || CONVERT_MENU_WIDTH;
  const menuHeight = menu.offsetHeight;
  const spaceRight = window.innerWidth - panelBox.right - CONVERT_MENU_GAP;
  const spaceLeft = panelBox.left - CONVERT_MENU_GAP;
  const left = spaceRight >= menuWidth || spaceRight >= spaceLeft ? panelBox.right + CONVERT_MENU_GAP : panelBox.left - CONVERT_MENU_GAP - menuWidth;
  const overflow = panelBox.top + menuHeight - (window.innerHeight - CONVERT_MENU_GAP);
  const top = overflow > 0 ? panelBox.top - Math.min(overflow, Math.max(0, panelBox.top - CONVERT_MENU_GAP)) : panelBox.top;
  // 相对定位会叠进格式面板。改成视口坐标，后打开的这一层完整排在旁边。
  menu.style.position = "fixed";
  menu.style.top = `${Math.round(top)}px`;
  menu.style.left = `${Math.round(left)}px`;
  if (menu.dataset.raised !== "1") {
    menu.dataset.raised = "1";
    raisePopoverLayer(menu);
  }
}

function convertRow(holder: HTMLElement): HTMLElement | null {
  return holder.querySelector<HTMLElement>('.ce-inline-toolbar [data-item-name="convert-to"]');
}

function pointerOnConvert(holder: HTMLElement, node: EventTarget | null): boolean {
  if (!(node instanceof Node)) {
    return false;
  }
  const row = convertRow(holder);
  const menu = holder.querySelector(".ce-inline-toolbar .ce-popover--nested");
  return Boolean((row && row.contains(node)) || (menu && menu.contains(node)));
}

/** 桌面用悬停展开。触摸屏没有悬停，仍靠点击。 */
function hoverOpensConvert(): boolean {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

/** 选区工具栏每次打开都会重画，标签跟着当前块补上。第一行悬停就展开转换菜单。 */
export function bindInlineToolbarLayout(holder: HTMLElement, close?: () => void): () => void {
  closeInlineToolbar = close ?? null;
  let frame = 0;
  let closeTimer = 0;
  let fromHover = false;
  const schedule = () => {
    if (frame) {
      return;
    }
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      dressInlineToolbar(holder);
    });
  };
  const openConvert = () => {
    const row = convertRow(holder);
    if (!row || holder.querySelector(".ce-inline-toolbar .ce-popover--nested")) {
      return;
    }
    fromHover = true;
    row.click();
    fromHover = false;
  };
  const closeConvert = () => {
    const row = convertRow(holder);
    if (!row || !holder.querySelector(".ce-inline-toolbar .ce-popover--nested")) {
      return;
    }
    fromHover = true;
    row.click();
    fromHover = false;
  };
  const onMouseOver = (event: MouseEvent) => {
    if (!hoverOpensConvert() || !pointerOnConvert(holder, event.target)) {
      return;
    }
    window.clearTimeout(closeTimer);
    openConvert();
  };
  const onMouseOut = (event: MouseEvent) => {
    if (!hoverOpensConvert() || !pointerOnConvert(holder, event.target) || pointerOnConvert(holder, event.relatedTarget)) {
      return;
    }
    window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(closeConvert, 120);
  };
  const keepSelection = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest("input, textarea")) {
      return;
    }
    if (target.closest(".ce-inline-toolbar button, .ce-inline-toolbar .ce-popover-item")) {
      event.preventDefault();
    }
  };
  const ignoreClick = (event: MouseEvent) => {
    if (fromHover || !hoverOpensConvert()) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element) || !target.closest('[data-item-name="convert-to"]')) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  holder.addEventListener("mouseover", onMouseOver);
  holder.addEventListener("mouseout", onMouseOut);
  holder.addEventListener("mousedown", keepSelection, true);
  holder.addEventListener("click", ignoreClick, true);
  const observer = new MutationObserver(schedule);
  const watch = (node: Element) => observer.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  const toolbar = holder.querySelector(".ce-inline-toolbar");
  if (toolbar) {
    watch(toolbar);
  }
  const wait = new MutationObserver(() => {
    const node = holder.querySelector(".ce-inline-toolbar");
    if (!node) {
      return;
    }
    watch(node);
    schedule();
    wait.disconnect();
  });
  if (!toolbar) {
    wait.observe(holder, { childList: true, subtree: true });
  }
  const onViewport = () => {
    const bar = holder.querySelector<HTMLElement>(".ce-inline-toolbar");
    if (bar && isMobileSheet()) {
      pinFormatSheet(bar, true);
    }
  };
  window.visualViewport?.addEventListener("resize", onViewport);
  window.visualViewport?.addEventListener("scroll", onViewport);
  window.addEventListener("resize", onViewport);
  schedule();
  return () => {
    closeInlineToolbar = null;
    if (frame) {
      window.cancelAnimationFrame(frame);
    }
    window.clearTimeout(closeTimer);
    observer.disconnect();
    wait.disconnect();
    holder.removeEventListener("mouseover", onMouseOver);
    holder.removeEventListener("mouseout", onMouseOut);
    holder.removeEventListener("mousedown", keepSelection, true);
    holder.removeEventListener("click", ignoreClick, true);
    window.visualViewport?.removeEventListener("resize", onViewport);
    window.visualViewport?.removeEventListener("scroll", onViewport);
    window.removeEventListener("resize", onViewport);
    document.querySelector(".ce-convert-sheet-overlay")?.remove();
    document.querySelector(".ce-format-sheet-overlay")?.remove();
  };
}

import { t } from "@/i18n";
import { lucideSvg } from "@/lib/lucideSvg";
import { isMobileViewport } from "@/lib/mobile";
import { blockIconKey, caretBlock } from "./toolbarPlace";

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
  if (isMobileViewport()) {
    const bar = holder.querySelector(".ce-inline-toolbar .ce-popover--opened, .ce-inline-toolbar .ce-popover--inline");
    if (bar) {
      closeInlineToolbar?.();
    }
    syncConvertOverlay(null, false);
    return;
  }
  const bar = holder.querySelector<HTMLElement>(".ce-inline-toolbar");
  const popover = bar?.querySelector<HTMLElement>(".ce-popover--inline:not(.ce-popover--nested)");
  const style = bar?.querySelector<HTMLElement>('[data-item-name="convert-to"]');
  if (!bar || !popover || !style) {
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

export { isMobileViewport } from "@/lib/mobile";

/** 后打开的弹层盖住先打开的。颜色面板和「普通文本」菜单共用这一层。 */
export function raisePopoverLayer(node: HTMLElement) {
  popoverLayer += 1;
  node.style.zIndex = String(popoverLayer);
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
    document.querySelector(".ce-convert-sheet-overlay")?.remove();
  };
}

import type EditorJS from "@editorjs/editorjs";
import { lucideSvg } from "@/lib/lucideSvg";
import { MOBILE_QUERY } from "@/lib/mobile";
import { menuIcons } from "../format/menuIcons";
import { dressSlashColorGroups } from "./toolbarSlash";

export function caretBlock(holder: HTMLElement): HTMLElement | null {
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
  if (!head || head.closest(".cdx-toggle")) {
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
  if (block.querySelector(".cdx-code") && !block.querySelector(".cdx-toggle")) {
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
  if (window.matchMedia(MOBILE_QUERY).matches) {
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

/** 顶层块列表（不含嵌套）。 */
export function topBlocks(holder: HTMLElement): HTMLElement[] {
  const redactor = holder.querySelector(":scope > .codex-editor > .codex-editor__redactor");
  const root = redactor ?? holder;
  return Array.from(root.querySelectorAll<HTMLElement>(":scope > .ce-block"));
}

/** 工具栏当前对齐的块：按手柄垂直位置找，找不到再退回光标所在块。 */
export function toolbarTargetBlock(holder: HTMLElement): HTMLElement | null {
  const toolbar = holder.querySelector<HTMLElement>(".ce-toolbar");
  const actions = toolbar?.querySelector<HTMLElement>(".ce-toolbar__actions");
  if (toolbar?.classList.contains("ce-toolbar--opened") && actions) {
    const handle = actions.getBoundingClientRect();
    const mid = handle.top + handle.height / 2;
    for (const block of topBlocks(holder)) {
      const box = block.getBoundingClientRect();
      if (mid >= box.top && mid <= box.bottom) {
        return block;
      }
    }
  }
  return caretBlock(holder);
}

function blockApi(editor: EditorJS, block: HTMLElement): { id?: string } | undefined {
  try {
    return (editor.blocks as { getBlockByElement?: (node: HTMLElement) => { id?: string } | undefined }).getBlockByElement?.(block);
  } catch {
    return undefined;
  }
}

/** 打开调整前把 currentBlock 同步到工具栏对准的那一块。 */
export function syncCurrentBlock(editor: EditorJS, holder: HTMLElement) {
  const block = toolbarTargetBlock(holder);
  if (!block) {
    return;
  }
  const api = blockApi(editor, block);
  if (!api?.id) {
    return;
  }
  try {
    editor.caret.setToBlock(api.id, "end");
  } catch {
    /* 同步失败时仍尝试打开菜单 */
  }
}

const slashPins = new WeakMap<HTMLElement, HTMLElement>();

/** `/` 打开块菜单时钉住触发块，鼠标滑过别的块也不把菜单带走。 */
export function pinSlashBlock(holder: HTMLElement, block: HTMLElement | null) {
  if (block && holder.contains(block)) {
    slashPins.set(holder, block);
    return;
  }
  slashPins.delete(holder);
}

export function slashPinnedBlock(holder: HTMLElement): HTMLElement | null {
  const block = slashPins.get(holder);
  return block?.isConnected ? block : null;
}

export function toolboxOpened(holder: HTMLElement): boolean {
  return Boolean(holder.querySelector(".codex-editor--toolbox-opened"));
}

export function bindToolbarAnchor(holder: HTMLElement): () => void {
  let pointerBlock: HTMLElement | null = null;
  let frame = 0;
  let lockedTop: string | null = null;

  const align = () => {
    frame = 0;
    const toolbar = holder.querySelector<HTMLElement>(".ce-toolbar");
    if (toolboxOpened(holder)) {
      const pinned = slashPinnedBlock(holder);
      if (pinned && lockedTop === null) {
        placeToolbar(holder, pinned);
        lockedTop = toolbar?.style.top ?? "";
      } else if (lockedTop !== null && toolbar && toolbar.style.top !== lockedTop) {
        toolbar.style.top = lockedTop;
      }
      dressSlashColorGroups(holder);
      return;
    }
    lockedTop = null;
    const block = pointerBlock?.isConnected ? pointerBlock : caretBlock(holder);
    if (block) {
      placeToolbar(holder, block);
    }
    dressSlashColorGroups(holder);
  };
  const schedule = () => {
    if (frame) {
      return;
    }
    frame = window.requestAnimationFrame(align);
  };

  const onMove = (event: MouseEvent) => {
    if (holder.dataset.blockDragging === "1" || toolboxOpened(holder)) {
      return;
    }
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
  const observe = (node: Element) => observer.observe(node, { attributes: true, childList: true, subtree: true, attributeFilter: ["class"] });
  observe(holder);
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

import { cssColor } from "@/lib/document/inline";
import { FAKE_HIGHLIGHT } from "./useColorStyle";

const HIGHLIGHT = "editor-kept-selection";

type GuardedExec = typeof document.execCommand & { __colorGuard?: boolean };

let holders = 0;
let originalExec: typeof document.execCommand | null = null;
let guardedExec: GuardedExec | null = null;
const keptRanges = new Map<HTMLElement, Range>();

function unwrapNode(node: HTMLElement) {
  node.replaceWith(...node.childNodes);
}

/** 假高亮是编辑器临时涂上的底色，清掉后正文不应留下这块颜色。 */
export function stripFakeHighlight(root: ParentNode) {
  const nodes = [...root.querySelectorAll("span, font")].reverse();
  for (const node of nodes) {
    if (!(node instanceof HTMLElement) || !node.isConnected || cssColor(node.style.backgroundColor) !== FAKE_HIGHLIGHT) {
      continue;
    }
    node.style.removeProperty("background-color");
    if (node.getAttribute("style")?.trim()) {
      continue;
    }
    node.removeAttribute("style");
    const bare = node.attributes.length === 0 && !node.classList.contains("cdx-color");
    if (bare && (node.tagName === "SPAN" || node.tagName === "FONT")) {
      unwrapNode(node);
    }
  }
}

/** 挡住选区高亮的 backColor。透明清除会把用户刚涂的背景色一起清掉，假高亮也不该写进正文。 */
export function guardHighlightCommand() {
  const current = document.execCommand;
  if (!current || (current as GuardedExec).__colorGuard) {
    return;
  }
  originalExec = current.bind(document);
  const guarded = ((command: string, showUi?: boolean, value?: string) => {
    const name = String(command).toLowerCase();
    if (name === "backcolor" || name === "hilitecolor") {
      return true;
    }
    return originalExec?.(command, showUi ?? false, value) ?? false;
  }) as GuardedExec;
  guarded.__colorGuard = true;
  guardedExec = guarded;
  try {
    document.execCommand = guarded;
  } catch {
    guardedExec = null;
    originalExec = null;
  }
}

function releaseHighlightCommand() {
  if (guardedExec && document.execCommand === guardedExec && originalExec) {
    document.execCommand = originalExec;
  }
  guardedExec = null;
  originalExec = null;
}

function cssHighlightPaints(): boolean {
  if (typeof CSS === "undefined" || !CSS.highlights || typeof Highlight !== "function") {
    return false;
  }
  const ua = navigator.userAgent;
  return !(/AppleWebKit\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua));
}

function convertOpen(holder: HTMLElement): boolean {
  return Boolean(holder.querySelector(".ce-inline-toolbar .ce-popover--nested"));
}

function rangeInHolder(range: Range, holder: HTMLElement): boolean {
  const node = range.commonAncestorContainer;
  const host = node instanceof Element ? node : node.parentElement;
  return Boolean(host && holder.contains(host) && host.closest(".codex-editor__redactor, [contenteditable='true']"));
}

function liveRange(holder: HTMLElement): Range | null {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return null;
  }
  const range = selection.getRangeAt(0);
  return rangeInHolder(range, holder) ? range.cloneRange() : null;
}

function editorFocused(holder: HTMLElement): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !holder.contains(active)) {
    return false;
  }
  return Boolean(active.closest("[contenteditable='true']"));
}

function overlayHost(holder: HTMLElement): HTMLElement {
  return holder.querySelector<HTMLElement>(":scope > .codex-editor") ?? holder;
}

/** 各编辑器各自留下自己的选区。合成一条 Highlight，关掉其中一个时不会清掉另一个。 */
function publishHighlights() {
  const api = typeof CSS === "undefined" ? undefined : CSS.highlights;
  if (!api) {
    return;
  }
  if (!cssHighlightPaints()) {
    api.delete(HIGHLIGHT);
    return;
  }
  const highlight = new Highlight();
  for (const range of keptRanges.values()) {
    if (range.startContainer.isConnected && !range.collapsed) {
      highlight.add(range);
    }
  }
  if (highlight.size === 0) {
    api.delete(HIGHLIGHT);
    return;
  }
  api.set(HIGHLIGHT, highlight);
}

function clearPaint(holder: HTMLElement) {
  keptRanges.delete(holder);
  overlayHost(holder).querySelectorAll(":scope > .editor-selection-overlay").forEach((node) => node.remove());
  publishHighlights();
}

function paintOverlay(holder: HTMLElement, range: Range) {
  const host = overlayHost(holder);
  const layer = document.createElement("div");
  layer.className = "editor-selection-overlay";
  layer.setAttribute("aria-hidden", "true");
  layer.style.zIndex = "-1";
  const origin = host.getBoundingClientRect();
  const style = getComputedStyle(host);
  const borderLeft = Number.parseFloat(style.borderLeftWidth) || 0;
  const borderTop = Number.parseFloat(style.borderTopWidth) || 0;
  for (const rect of range.getClientRects()) {
    if (rect.width < 1 || rect.height < 1) {
      continue;
    }
    const mark = document.createElement("div");
    mark.className = "editor-selection-mark";
    mark.style.left = `${rect.left - origin.left - borderLeft + host.scrollLeft}px`;
    mark.style.top = `${rect.top - origin.top - borderTop + host.scrollTop}px`;
    mark.style.width = `${rect.width}px`;
    mark.style.height = `${rect.height}px`;
    layer.append(mark);
  }
  if (layer.childElementCount === 0) {
    return;
  }
  host.insertBefore(layer, host.firstChild);
}

function paintRange(holder: HTMLElement, range: Range) {
  clearPaint(holder);
  if (!range.startContainer.isConnected || range.collapsed) {
    return;
  }
  if (cssHighlightPaints() && CSS.highlights) {
    keptRanges.set(holder, range);
    publishHighlights();
    return;
  }
  paintOverlay(holder, range);
}

/**
 * 转换菜单会抢走焦点，原生选区就看不见了。
 * Editor.js 这时会把选中文字涂成底色；这里拦住那次涂色，改用不改文档的选区提示。
 */
export function bindSelectionHighlight(holder: HTMLElement): () => void {
  holders += 1;
  guardHighlightCommand();
  stripFakeHighlight(holder);
  let kept: Range | null = liveRange(holder);
  let frame = 0;
  let convertWasOpen = false;

  const remember = () => {
    const live = liveRange(holder);
    if (live) {
      kept = live;
    }
  };

  const paint = () => {
    const open = convertOpen(holder);
    const live = liveRange(holder);
    // 全选后转换菜单会涂上假高亮。挂载时正文还没画出来，这里在菜单开关和选区收起后再清一次。
    if ((open && !convertWasOpen) || (!open && convertWasOpen) || (!open && !live && kept && !kept.collapsed)) {
      stripFakeHighlight(holder);
    }
    convertWasOpen = open;
    if (!open) {
      clearPaint(holder);
      return;
    }
    remember();
    if (editorFocused(holder) && liveRange(holder)) {
      clearPaint(holder);
      return;
    }
    if (!kept || kept.collapsed || !kept.startContainer.isConnected) {
      clearPaint(holder);
      return;
    }
    paintRange(holder, kept);
  };

  const schedule = () => {
    if (frame) {
      return;
    }
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      paint();
    });
  };

  const onSelectionChange = () => {
    remember();
    schedule();
  };

  document.addEventListener("selectionchange", onSelectionChange);
  holder.addEventListener("focusin", schedule);
  holder.addEventListener("focusout", schedule);
  holder.addEventListener("scroll", schedule, true);
  const observer = new MutationObserver(schedule);
  observer.observe(holder, { childList: true, subtree: true });
  schedule();

  return () => {
    if (frame) {
      window.cancelAnimationFrame(frame);
    }
    observer.disconnect();
    document.removeEventListener("selectionchange", onSelectionChange);
    holder.removeEventListener("focusin", schedule);
    holder.removeEventListener("focusout", schedule);
    holder.removeEventListener("scroll", schedule, true);
    clearPaint(holder);
    holders = Math.max(0, holders - 1);
    if (holders === 0) {
      releaseHighlightCommand();
    }
  };
}

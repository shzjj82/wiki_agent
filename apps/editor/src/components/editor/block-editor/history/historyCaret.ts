import type EditorJS from "@editorjs/editorjs";
import type { HistoryCaret } from "./useDocHistory";

/** TreeWalker 文本偏移：读写必须同一算法 */
export function readTextOffset(root: HTMLElement): number | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed || !selection.anchorNode) {
    return null;
  }
  let node: Node | null = selection.anchorNode;
  let offset = selection.anchorOffset;
  if (node !== root && !root.contains(node)) {
    return null;
  }
  if (node.nodeType !== Node.TEXT_NODE) {
    const at = node.childNodes[offset];
    const prev = offset > 0 ? node.childNodes[offset - 1] : null;
    if (at?.nodeType === Node.TEXT_NODE) {
      node = at;
      offset = 0;
    } else if (prev?.nodeType === Node.TEXT_NODE) {
      node = prev;
      offset = prev.textContent?.length ?? 0;
    } else {
      return null;
    }
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let total = 0;
  let current: Node | null = walker.nextNode();
  while (current) {
    if (current === node) {
      return total + offset;
    }
    total += current.textContent?.length ?? 0;
    current = walker.nextNode();
  }
  return total;
}

export function writeTextOffset(root: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let left = Math.max(0, offset);
  let node = walker.nextNode();
  let last: Node | null = null;
  while (node) {
    last = node;
    const length = node.textContent?.length ?? 0;
    if (left <= length) {
      const range = document.createRange();
      range.setStart(node, left);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return;
    }
    left -= length;
    node = walker.nextNode();
  }
  if (!last) {
    return;
  }
  const range = document.createRange();
  range.setStart(last, last.textContent?.length ?? 0);
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function blockEditables(blockEl: HTMLElement): HTMLElement[] {
  return Array.from(blockEl.querySelectorAll<HTMLElement>("[contenteditable='true']")).filter(
    (el) => !el.closest(".ce-inline-toolbar, .ce-popover, .ce-toolbox"),
  );
}

export function snapshotHistoryCaret(editor: EditorJS, holder: HTMLElement | null): HistoryCaret | null {
  try {
    const index = editor.blocks.getCurrentBlockIndex();
    if (index < 0) {
      return null;
    }
    const block = editor.blocks.getBlockByIndex(index);
    const selection = window.getSelection();
    const host =
      selection?.anchorNode instanceof Element
        ? selection.anchorNode
        : selection?.anchorNode?.parentElement ?? null;
    const editable = host?.closest<HTMLElement>("[contenteditable='true']");
    if (!editable || !holder?.contains(editable)) {
      return { index, blockId: block?.id };
    }
    const blockEl = editable.closest<HTMLElement>(".ce-block");
    const inputs = blockEl ? blockEditables(blockEl) : [];
    const inputIndex = Math.max(0, inputs.indexOf(editable));
    const offset = readTextOffset(editable);
    return {
      index,
      blockId: block?.id,
      inputIndex: inputIndex >= 0 ? inputIndex : 0,
      offset: offset ?? undefined,
    };
  } catch {
    return null;
  }
}

/**
 * 块被 update/replace 后，Editor.js setToBlock(default, offset) 常因 currentInput 为空而空操作。
 * 这里只用来同步「当前块」，真正落点一律走 DOM。
 */
export function applyHistoryCaret(editor: EditorJS, holder: HTMLElement | null, caret: HistoryCaret | null): number {
  const last = editor.blocks.getBlocksCount() - 1;
  if (last < 0) {
    return -1;
  }
  let target = caret?.index ?? 0;
  if (caret?.blockId) {
    try {
      const byId = editor.blocks.getBlockIndex(caret.blockId);
      if (byId >= 0) {
        target = byId;
      }
    } catch {
      /* index */
    }
  }
  target = Math.min(Math.max(target, 0), last);

  const blockEl = holder?.querySelectorAll<HTMLElement>(".ce-block")[target];
  const inputs = blockEl ? blockEditables(blockEl) : [];
  const editable = inputs[caret?.inputIndex ?? 0] ?? inputs[0];

  if (editable && typeof caret?.offset === "number") {
    // 有偏移：只走 DOM，避免 setToBlock(end) 先甩到块尾再改回来
    editable.focus({ preventScroll: true });
    writeTextOffset(editable, caret.offset);
    return target;
  }

  try {
    editor.caret.setToBlock(target, "end");
  } catch {
    editable?.focus({ preventScroll: true });
  }
  return target;
}

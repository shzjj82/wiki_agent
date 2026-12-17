import type EditorJS from "@editorjs/editorjs";
import { t } from "@/i18n";
import { syncCurrentBlock, toolbarTargetBlock, topBlocks } from "./toolbarPlace";

export function dressSlashColorGroups(holder: HTMLElement) {
  const items = holder.querySelector<HTMLElement>(".ce-toolbox .ce-popover__items");
  if (!items || items.closest(".ce-inline-toolbar")) {
    return;
  }
  placeSlashGroup(items, "colorText", t("blockEditor.colorText"));
  placeSlashGroup(items, "colorBackground", t("blockEditor.colorBackground"));
}

function placeSlashGroup(items: HTMLElement, name: string, text: string) {
  const first = items.querySelector<HTMLElement>(`:scope > .ce-popover-item[data-item-name="${name}"]:not(.ce-popover-item--hidden)`);
  let label = items.querySelector<HTMLElement>(`:scope > [data-slash-group="${name}"]`);
  if (!first) {
    label?.remove();
    return;
  }
  if (!label) {
    label = document.createElement("div");
    label.className = "ce-popover-group-label";
    label.dataset.slashGroup = name;
  }
  label.textContent = text;
  if (label.nextElementSibling !== first) {
    first.before(label);
  }
}

function clearDropMark(holder: HTMLElement) {
  holder.querySelectorAll(".ce-block--drop-before, .ce-block--drop-after").forEach((node) => {
    node.classList.remove("ce-block--drop-before", "ce-block--drop-after");
  });
}

/**
 * ⋮：点击开/关调整；按住拖动改用指针重排（不再走 HTML5 drag + editorjs-drag-drop）。
 * 旧插件每次 drag 事件都会扫全部块改边框，拖起来会明显卡。
 */
export function bindSettingsDragGuard(holder: HTMLElement, editor: EditorJS): () => void {
  const THRESHOLD = 5;
  const EDGE = 56;
  const MAX_SPEED = 22;
  let pointerId: number | null = null;
  let origin: { x: number; y: number } | null = null;
  let fromIndex = -1;
  let insertAt = -1;
  let dragging = false;
  let frame = 0;
  let lastY = 0;

  const settingsButton = (target: EventTarget | null): HTMLElement | null => {
    if (!(target instanceof Element)) {
      return null;
    }
    const button = target.closest<HTMLElement>(".ce-toolbar__settings-btn");
    return button && holder.contains(button) ? button : null;
  };

  const scrollerOf = (): HTMLElement | null =>
    (holder.closest(".ws-scrollbar") as HTMLElement | null) ??
    (holder.closest("[data-scroll-root]") as HTMLElement | null);

  /** 指针贴着可视区上下沿时带动滚动容器，否则拖到屏幕外就停住了 */
  const autoScroll = (): boolean => {
    const scroller = scrollerOf();
    if (!scroller) {
      return false;
    }
    const box = scroller.getBoundingClientRect();
    let delta = 0;
    if (lastY < box.top + EDGE) {
      const t = Math.min(1, (box.top + EDGE - lastY) / EDGE);
      delta = -Math.max(2, Math.ceil(MAX_SPEED * t));
    } else if (lastY > box.bottom - EDGE) {
      const t = Math.min(1, (lastY - (box.bottom - EDGE)) / EDGE);
      delta = Math.max(2, Math.ceil(MAX_SPEED * t));
    }
    if (!delta) {
      return false;
    }
    const before = scroller.scrollTop;
    scroller.scrollTop = before + delta;
    return scroller.scrollTop !== before;
  };

  const paintDrop = () => {
    const blocks = topBlocks(holder);
    if (!blocks.length || fromIndex < 0) {
      return;
    }
    let next = blocks.length;
    for (let index = 0; index < blocks.length; index += 1) {
      const box = blocks[index]!.getBoundingClientRect();
      if (lastY < box.top + box.height / 2) {
        next = index;
        break;
      }
    }
    insertAt = next;
    clearDropMark(holder);
    if (next < blocks.length) {
      blocks[next]!.classList.add("ce-block--drop-before");
    } else if (blocks.length) {
      blocks[blocks.length - 1]!.classList.add("ce-block--drop-after");
    }
  };

  const tick = () => {
    if (!dragging) {
      frame = 0;
      return;
    }
    autoScroll();
    paintDrop();
    frame = window.requestAnimationFrame(tick);
  };

  const endDrag = (commit: boolean) => {
    const from = fromIndex;
    const toRaw = insertAt;
    pointerId = null;
    origin = null;
    fromIndex = -1;
    insertAt = -1;
    if (frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
    clearDropMark(holder);
    holder.dataset.blockDragging = "";
    document.body.classList.remove("is-block-dragging");
    if (!dragging) {
      return;
    }
    dragging = false;
    if (!commit || from < 0 || toRaw < 0) {
      return;
    }
    let to = toRaw;
    if (from < to) {
      to -= 1;
    }
    if (to === from || to < 0) {
      return;
    }
    try {
      editor.blocks.move(to, from);
    } catch {
      /* 移动失败就保持原位 */
    }
  };

  const onPointerDownCapture = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    const button = settingsButton(event.target);
    if (!button) {
      return;
    }
    // 拦住 Editor.js 的 mousedown 开菜单；不用 HTML5 drag，可放心 preventDefault。
    event.preventDefault();
    event.stopPropagation();
    button.setAttribute("draggable", "false");
    try {
      button.setPointerCapture(event.pointerId);
    } catch {
      /* 部分环境不支持 capture */
    }
    const block = toolbarTargetBlock(holder);
    const blocks = topBlocks(holder);
    fromIndex = block ? blocks.indexOf(block) : -1;
    if (fromIndex < 0) {
      const current = editor.blocks.getCurrentBlockIndex();
      fromIndex = current >= 0 ? current : -1;
    }
    pointerId = event.pointerId;
    origin = { x: event.clientX, y: event.clientY };
    lastY = event.clientY;
    dragging = false;
    insertAt = fromIndex;
  };

  const onPointerMove = (event: PointerEvent) => {
    if (pointerId === null || event.pointerId !== pointerId || !origin) {
      return;
    }
    lastY = event.clientY;
    if (!dragging) {
      if (Math.abs(event.clientX - origin.x) <= THRESHOLD && Math.abs(event.clientY - origin.y) <= THRESHOLD) {
        return;
      }
      if (fromIndex < 0) {
        return;
      }
      dragging = true;
      holder.dataset.blockDragging = "1";
      document.body.classList.add("is-block-dragging");
      try {
        editor.toolbar.close();
      } catch {
        /* */
      }
      if (!frame) {
        frame = window.requestAnimationFrame(tick);
      }
      return;
    }
    if (!frame) {
      frame = window.requestAnimationFrame(tick);
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    if (pointerId === null || event.pointerId !== pointerId) {
      return;
    }
    const wasDragging = dragging;
    const button = settingsButton(event.target);
    endDrag(wasDragging);
    if (!wasDragging && button) {
      window.requestAnimationFrame(() => {
        syncCurrentBlock(editor, holder);
        editor.toolbar.toggleBlockSettings();
      });
    }
  };

  const onPointerCancel = (event: PointerEvent) => {
    if (pointerId === null || event.pointerId !== pointerId) {
      return;
    }
    endDrag(false);
  };

  // 仍挡住 Editor.js 绑在按钮上的 mousedown（部分环境 pointer 之外还会触发）
  const onMouseDownCapture = (event: MouseEvent) => {
    if (event.button !== 0 || !settingsButton(event.target)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  holder.addEventListener("pointerdown", onPointerDownCapture, true);
  holder.addEventListener("pointermove", onPointerMove);
  holder.addEventListener("pointerup", onPointerUp);
  holder.addEventListener("pointercancel", onPointerCancel);
  holder.addEventListener("mousedown", onMouseDownCapture, true);

  return () => {
    endDrag(false);
    holder.removeEventListener("pointerdown", onPointerDownCapture, true);
    holder.removeEventListener("pointermove", onPointerMove);
    holder.removeEventListener("pointerup", onPointerUp);
    holder.removeEventListener("pointercancel", onPointerCancel);
    holder.removeEventListener("mousedown", onMouseDownCapture, true);
  };
}

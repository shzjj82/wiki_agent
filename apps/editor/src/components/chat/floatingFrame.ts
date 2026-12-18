import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  clampChatFrame,
  loadChatFrame,
  saveChatFrame,
  type ChatFrame,
  type ChatFrameSpec,
} from "@/store/chatFrame";

export type { ChatFrame, ChatFrameSpec };
export { clampChatFrame, defaultChatFrame, loadChatFrame, saveChatFrame } from "@/store/chatFrame";
export type ResizeCorner = "nw" | "ne" | "sw" | "se";
export type ChatDragMode = "move" | ResizeCorner;

export function resizeChatFrame(start: ChatFrame, dx: number, dy: number, corner: ResizeCorner, spec: Pick<ChatFrameSpec, "minW" | "minH">): ChatFrame {
  const maxW = Math.max(spec.minW, window.innerWidth - 16);
  const maxH = Math.max(spec.minH, window.innerHeight - 16);
  const east = corner === "ne" || corner === "se";
  const south = corner === "sw" || corner === "se";
  const w = Math.min(Math.max(east ? start.w + dx : start.w - dx, spec.minW), maxW);
  const h = Math.min(Math.max(south ? start.h + dy : start.h - dy, spec.minH), maxH);
  return clampChatFrame(
    {
      w,
      h,
      x: east ? start.x : start.x + start.w - w,
      y: south ? start.y : start.y + start.h - h,
    },
    spec,
  );
}

export function useChatFrame(open: boolean, focusToken: number, spec: ChatFrameSpec, fallback: ChatFrame) {
  const [frame, setFrame] = useState<ChatFrame>(() => (typeof window === "undefined" ? fallback : loadChatFrame(spec)));
  const dragRef = useRef<{ pointer: number; x: number; y: number; start: ChatFrame; mode: ChatDragMode } | null>(null);

  useEffect(() => {
    if (open) {
      setFrame(loadChatFrame(spec));
    }
  }, [open, focusToken, spec.storageKey]);

  useEffect(() => {
    const onResize = () => setFrame((prev) => clampChatFrame(prev, spec));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [spec.minW, spec.minH]);

  useEffect(() => {
    if (!open || dragRef.current) {
      return;
    }
    saveChatFrame(spec.storageKey, frame);
  }, [frame, open, spec.storageKey]);

  const beginDrag = (event: ReactPointerEvent, mode: ChatDragMode) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragRef.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: frame, mode };
  };

  const onDragMove = (event: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointer !== event.pointerId) {
      return;
    }
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (drag.mode === "move") {
      setFrame(clampChatFrame({ ...drag.start, x: drag.start.x + dx, y: drag.start.y + dy }, spec));
      return;
    }
    setFrame(resizeChatFrame(drag.start, dx, dy, drag.mode, spec));
  };

  const endDrag = (event: ReactPointerEvent) => {
    if (dragRef.current?.pointer === event.pointerId) {
      dragRef.current = null;
      if (open) {
        saveChatFrame(spec.storageKey, frame);
      }
    }
  };

  return { frame, setFrame, beginDrag, onDragMove, endDrag };
}

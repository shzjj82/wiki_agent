import { HISTORY_SIDEBAR_W } from "@/components/agents/chat/HistoryPanel";
import {
  useChatFrame,
  type ChatFrame,
  type ChatFrameSpec,
  type ResizeCorner,
} from "@/components/agents/chat/floatingFrame";

export type Frame = ChatFrame;
export type { ResizeCorner };

const FRAME_KEY = "editor:wiki-chat-frame";
const MIN_W = 340;
const MIN_H = 480;
const DEFAULT_H = 720;
const LEGACY_H = 560;

const WIKI_FRAME: ChatFrameSpec = {
  storageKey: FRAME_KEY,
  minW: MIN_W,
  minH: MIN_H,
  defaultW: 400,
  defaultH: DEFAULT_H,
  legacyH: LEGACY_H,
};

export function windowBox(frame: Frame, historyOpen: boolean): { left: number; width: number } {
  if (!historyOpen) {
    return { left: frame.x, width: frame.w };
  }
  const extra = HISTORY_SIDEBAR_W;
  const preferLeft = frame.x - extra;
  if (preferLeft >= 8) {
    return { left: preferLeft, width: frame.w + extra };
  }
  const maxRight = window.innerWidth - 8;
  return { left: frame.x, width: Math.min(frame.w + extra, Math.max(frame.w, maxRight - frame.x)) };
}

export function useFloatingFrame(open: boolean, focusToken: number) {
  return useChatFrame(open, focusToken, WIKI_FRAME, { x: 24, y: 24, w: 400, h: DEFAULT_H });
}

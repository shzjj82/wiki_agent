export type ChatFrame = { x: number; y: number; w: number; h: number };

export type ChatFrameSpec = {
  storageKey: string;
  minW: number;
  minH: number;
  defaultW: number;
  defaultH: number;
  /** 知识库浮窗把这个高度当成未调整过的旧默认值 */
  legacyH?: number;
};

export function defaultChatFrame(spec: ChatFrameSpec): ChatFrame {
  const w = Math.min(spec.defaultW, Math.max(spec.minW, window.innerWidth - 32));
  const h = Math.min(spec.defaultH, Math.max(spec.minH, window.innerHeight - 40));
  return {
    w,
    h,
    x: Math.max(16, window.innerWidth - w - 24),
    y: Math.max(16, window.innerHeight - h - 24),
  };
}

export function clampChatFrame(frame: ChatFrame, spec: Pick<ChatFrameSpec, "minW" | "minH">): ChatFrame {
  const w = Math.min(Math.max(frame.w, spec.minW), Math.max(spec.minW, window.innerWidth - 16));
  const h = Math.min(Math.max(frame.h, spec.minH), Math.max(spec.minH, window.innerHeight - 16));
  return {
    w,
    h,
    x: Math.min(Math.max(8, frame.x), Math.max(8, window.innerWidth - w - 8)),
    y: Math.min(Math.max(8, frame.y), Math.max(8, window.innerHeight - h - 8)),
  };
}

export function loadChatFrame(spec: ChatFrameSpec): ChatFrame {
  try {
    const raw = localStorage.getItem(spec.storageKey);
    if (!raw) {
      return defaultChatFrame(spec);
    }
    const parsed = JSON.parse(raw) as Partial<ChatFrame>;
    const base = defaultChatFrame(spec);
    const savedH = Number(parsed.h) || 0;
    const useDefaultH = Boolean(spec.legacyH) && (!savedH || savedH === spec.legacyH);
    return clampChatFrame(
      {
        x: Number(parsed.x) || base.x,
        y: useDefaultH ? base.y : Number(parsed.y) || base.y,
        w: Number(parsed.w) || base.w,
        h: useDefaultH ? base.h : savedH || base.h,
      },
      spec,
    );
  } catch {
    return defaultChatFrame(spec);
  }
}

export function saveChatFrame(storageKey: string, frame: ChatFrame) {
  localStorage.setItem(storageKey, JSON.stringify(frame));
}

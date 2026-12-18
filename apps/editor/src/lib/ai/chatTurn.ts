import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { AiAttachment } from "@myblog/shared";
import { uid, withRemoteImageUrls, type ChatBubble, type LocalAttachment } from "@/lib/ai/chat";
import { publishChatAttachments } from "@/lib/ai/publishAttachments";

export function isAbortError(err: unknown): boolean {
  return (err instanceof DOMException && err.name === "AbortError") || (err instanceof Error && err.name === "AbortError");
}

/** 用户气泡 + 空的助手气泡，发送和重新生成都走这一步 */
export function beginChatTurn(current: ChatBubble[], user: ChatBubble): { history: ChatBubble[]; assistantId: string; next: ChatBubble[] } {
  const history = [...current, user];
  const assistantId = uid();
  return { history, assistantId, next: [...history, { id: assistantId, role: "assistant", content: "" }] };
}

export function appendAssistantDelta(bubbles: ChatBubble[], assistantId: string, delta: string): ChatBubble[] {
  return bubbles.map((item) => (item.id === assistantId ? { ...item, content: item.content + delta } : item));
}

/** 把连续到达的 token 合成一次更新，避免每个字都重排 Markdown。 */
export function createDeltaCoalescer(apply: (delta: string) => void) {
  let pending = "";
  let frame = 0;
  const flush = () => {
    frame = 0;
    if (!pending) {
      return;
    }
    const delta = pending;
    pending = "";
    apply(delta);
  };
  return {
    push(delta: string) {
      pending += delta;
      if (!frame) {
        frame = window.requestAnimationFrame(flush);
      }
    },
    flush() {
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
      flush();
    },
  };
}

export function replaceAssistantBubble(
  bubbles: ChatBubble[],
  assistantId: string,
  content: string,
  extra?: Partial<ChatBubble>,
): ChatBubble[] {
  return bubbles.map((item) => (item.id === assistantId ? { ...item, content, ...extra } : item));
}

export function bindPublishedAttachments(bubbles: ChatBubble[], userId: string, published: AiAttachment[]): ChatBubble[] {
  return bubbles.map((item) =>
    item.id === userId ? { ...item, attachments: withRemoteImageUrls(item.attachments, published) } : item,
  );
}

export async function publishTurnAttachments(
  attach: LocalAttachment[],
  setBubbles: Dispatch<SetStateAction<ChatBubble[]>>,
  userId: string,
): Promise<AiAttachment[]> {
  const published = await publishChatAttachments(attach);
  setBubbles((prev) => bindPublishedAttachments(prev, userId, published));
  return published;
}

export function abortChatTurn(abortRef: MutableRefObject<AbortController | null>) {
  abortRef.current?.abort();
  abortRef.current = null;
}

/** 中止上一轮并拿到这一轮的 signal。写作聊天发送前会取消未完成请求。 */
export function nextChatSignal(abortRef: MutableRefObject<AbortController | null>): AbortSignal {
  abortChatTurn(abortRef);
  const controller = new AbortController();
  abortRef.current = controller;
  return controller.signal;
}

export function startChatController(abortRef: MutableRefObject<AbortController | null>): AbortController {
  const controller = new AbortController();
  abortRef.current = controller;
  return controller;
}

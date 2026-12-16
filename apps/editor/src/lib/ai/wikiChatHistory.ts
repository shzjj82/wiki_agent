import { storedChatAttachments, uid, type ChatBubble, type LocalAttachment } from "@/lib/ai/chat";
import type { AgentConversationDetail, AgentConversationSummary } from "@/lib/ai/client";
import { historyFileTitle, unpackStoredFileAsk } from "@/components/wiki-chat/prompt";

export type WikiThread = {
  id: string;
  updatedAt: number;
  title: string;
  preview?: string;
  bubbles: ChatBubble[];
};

const ACTIVE_KEY = "editor:wiki-chat-active";

export function loadActiveThreadId(): string | null {
  return localStorage.getItem(ACTIVE_KEY);
}

export function saveActiveThreadId(id: string | null) {
  if (id) {
    localStorage.setItem(ACTIVE_KEY, id);
  } else {
    localStorage.removeItem(ACTIVE_KEY);
  }
}

function restoreUserBubble(message: AgentConversationDetail["messages"][number]): ChatBubble {
  const stored = storedChatAttachments(message.attachments);
  const unpacked = unpackStoredFileAsk(message.content);
  const images = stored.filter((file) => file.kind === "image");
  const texts = stored.filter((file) => file.kind === "text");
  const files: LocalAttachment[] = [
    ...images,
    ...(texts.length
      ? texts
      : (unpacked?.files.map((file) => ({ id: uid(), kind: "text" as const, name: file.name, text: file.text })) ?? [])),
  ];
  return {
    id: message.id || uid(),
    role: "user",
    content: unpacked ? unpacked.ask : message.content,
    ...(files.length ? { attachments: files } : {}),
    ...(message.sources?.length ? { sources: message.sources } : {}),
  };
}

export function summaryToThread(item: AgentConversationSummary): WikiThread {
  return {
    id: item.id,
    updatedAt: item.updatedAt,
    title: historyFileTitle(item.title) || item.title,
    preview: item.preview,
    bubbles: [],
  };
}

export function detailToThread(item: AgentConversationDetail): WikiThread {
  const bubbles = item.messages.map((message) => {
    if (message.role === "user") {
      return restoreUserBubble(message);
    }
    return {
      id: message.id || uid(),
      role: message.role,
      content: message.content,
      ...(message.sources?.length ? { sources: message.sources } : {}),
    };
  });
  const fileNames = bubbles.flatMap((bubble) => bubble.attachments?.map((file) => file.name) ?? []);
  return {
    id: item.id,
    updatedAt: item.updatedAt,
    title: historyFileTitle(item.title) || fileNames.join("、") || item.title,
    preview: item.preview,
    bubbles,
  };
}

/** 会话摘要有时会带上「用户：」，卡片上只留原话。 */
export function plainTalk(text: string): string {
  return text.replace(/\s+/g, " ").replace(/^(用户|助手|工作助手|user|assistant)\s*[:：]\s*/i, "").trim();
}

export function threadPreview(thread: WikiThread): string {
  const source = thread.preview?.trim()
    ? thread.preview
    : ([...thread.bubbles].reverse().find((item) => item.role === "assistant" && item.content.trim())?.content ?? "");
  return plainTalk(source).slice(0, 72);
}

export type HistoryGroupId = "today" | "yesterday" | "week" | "older";

export function historyGroup(updatedAt: number, now = Date.now()): HistoryGroupId {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  if (updatedAt >= today) {
    return "today";
  }
  if (updatedAt >= today - 86_400_000) {
    return "yesterday";
  }
  if (updatedAt >= today - 7 * 86_400_000) {
    return "week";
  }
  return "older";
}

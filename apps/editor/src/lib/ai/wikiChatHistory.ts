import { storedChatAttachments, uid, type ChatBubble, type LocalAttachment } from "@/lib/ai/chat";
import type { AgentConversationDetail, AgentConversationSummary } from "@/lib/ai/client";
import { historyFileTitle, unpackStoredFileAsk } from "@/lib/ai/wikiChatPrompt";
import {
  appendNote,
  closeProcess,
  fallbackProcess,
  processReasoning,
  processSteps,
  type ChatProcessState,
  type ProcessItem,
} from "@/lib/ai/chatProcess";
import { decodeMcpResults, hasMcpCall, isHandoff, stripGuide, stripGuideFromTitle, stripMcpCalls, stripStrayDsml } from "@/lib/ai/mcp/protocol";
import { recallProcess } from "@/store/chatProcessCache";

export type WikiThread = {
  id: string;
  updatedAt: number;
  title: string;
  preview?: string;
  bubbles: ChatBubble[];
};

export { loadActiveThreadId, saveActiveThreadId } from "@/store/wikiChatActive";

function restoreUserBubble(message: AgentConversationDetail["messages"][number]): ChatBubble {
  const stored = storedChatAttachments(message.attachments);
  const content = stripGuide(message.content);
  const unpacked = unpackStoredFileAsk(content);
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
    content: unpacked ? unpacked.ask : content,
    ...(files.length ? { attachments: files } : {}),
    ...(message.sources?.length ? { sources: message.sources } : {}),
  };
}

function cleanTitle(title: string): string {
  const plain = stripGuideFromTitle(title);
  return historyFileTitle(plain) || plain;
}

export function summaryToThread(item: AgentConversationSummary): WikiThread {
  return {
    id: item.id,
    updatedAt: item.updatedAt,
    title: cleanTitle(item.title),
    preview: stripMcpCalls(item.preview),
    bubbles: [],
  };
}

type StoredMessage = AgentConversationDetail["messages"][number];

function storedItems(message: StoredMessage): ProcessItem[] {
  const items = closeProcess(message.timeline?.length ? message.timeline : fallbackProcess(message.reasoning, message.steps), "done");
  return items.flatMap<ProcessItem>((item) => {
    if (item.kind === "step") {
      return [item];
    }
    const cleaned = item.kind === "note" ? stripMcpCalls(item.text) : stripStrayDsml(item.text);
    return cleaned.trim() ? [{ ...item, text: cleaned }] : [];
  });
}

function withProcess(bubble: ChatBubble, conversationId: string, items: ProcessItem[], message: StoredMessage, chained: boolean): ChatBubble {
  const steps = chained ? processSteps(items) : message.steps;
  const reasoning = chained ? processReasoning(items) : message.reasoning;
  const recalled = message.timeline?.length ? null : recallProcess(conversationId, reasoning, steps);
  const process: ChatProcessState | undefined = recalled ?? (items.length ? { items, ...(message.durationMs ? { durationMs: message.durationMs } : {}) } : undefined);
  return {
    ...bubble,
    ...(reasoning ? { reasoning } : {}),
    ...(steps?.length ? { steps } : {}),
    ...(process ? { process } : {}),
    ...(chained ? { chained: true } : {}),
  };
}

type Chain = { id: string; items: ProcessItem[]; last: StoredMessage; chained: boolean; held?: StoredMessage };

export function detailToThread(item: AgentConversationDetail): WikiThread {
  const bubbles: ChatBubble[] = [];
  /** 工具结果和它后面的回答并回同一轮 */
  let chain = null as Chain | null;
  const flush = (current: Chain | null) => {
    if (!current) {
      return;
    }
    const { id, items, chained } = current;
    // 接手的那次请求没有调用工具，就显示原来的回答
    const last = current.held && !hasMcpCall(current.last.content) ? current.held : current.last;
    const bubble: ChatBubble = {
      id,
      role: "assistant",
      content: stripMcpCalls(last.content),
      ...(last.sources?.length ? { sources: last.sources } : {}),
    };
    bubbles.push(withProcess(bubble, item.id, items, last, chained || hasMcpCall(last.content)));
  };
  for (const message of item.messages) {
    const id = message.id || uid();
    if (message.role === "user") {
      const results = decodeMcpResults(message.content);
      if (!results) {
        flush(chain);
        chain = null;
        bubbles.push(restoreUserBubble(message));
        continue;
      }
      const handoff = isHandoff(message.content);
      const before: ProcessItem[] = !chain ? [] : handoff ? chain.items : appendNote(chain.items, stripMcpCalls(chain.last.content));
      chain = {
        id: chain?.id ?? id,
        items: [...before, ...results.map((step) => ({ kind: "step" as const, step }))],
        last: { id, role: "assistant", content: "" },
        chained: true,
        ...(handoff && chain ? { held: chain.last } : {}),
      };
      continue;
    }
    if (chain?.chained && !chain.last.content) {
      chain = { ...chain, id, items: [...chain.items, ...storedItems(message)], last: message };
      continue;
    }
    flush(chain);
    chain = { id, items: storedItems(message), last: message, chained: false };
  }
  flush(chain);
  const fileNames = bubbles.flatMap((bubble) => bubble.attachments?.map((file) => file.name) ?? []);
  return {
    id: item.id,
    updatedAt: item.updatedAt,
    title: cleanTitle(item.title) || fileNames.join("、") || item.title,
    preview: previewOf(item.preview, bubbles),
    bubbles,
  };
}

function previewOf(preview: string, bubbles: ChatBubble[]): string {
  if (!/<mcp_|[|｜]\s*DSML\s*[|｜]|无需调用/i.test(preview)) {
    return preview;
  }
  const last = [...bubbles].reverse().find((bubble) => bubble.role === "assistant" && bubble.content.trim());
  return last?.content.replace(/\s+/g, " ").slice(0, 72) ?? "";
}

/** 会话摘要有时会带上「用户：」，卡片上只留原话。 */
export function plainTalk(text: string): string {
  return text.replace(/\s+/g, " ").replace(/^(用户|助手|工作助手|user|assistant)\s*[:：]\s*/i, "").trim();
}

export function threadPreview(thread: { preview?: string; bubbles: ChatBubble[] }): string {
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

import type { AiAttachment, AiChatMessage, AiChatResult, EditorJsDocument } from "@myblog/shared";
import { storedChatAttachments, type LocalAttachment } from "@/lib/ai/chat";
import { readSources, type WikiSource } from "@/lib/ai/sources";
import { dropProgress, readChatStep, readProcessItems, type ChatStep, type ProcessItem } from "@/lib/ai/chatProcess";
import { loadSession, requestAgentsJson, requestAgentsStream, type RemoteSession } from "@/store/remoteStore";
import { t } from "@/i18n";

type Envelope<T> = {
  success?: boolean;
  message?: string;
  code?: string | number;
  data?: T;
};

export type AiStatusResult = {
  enabled: boolean;
  model?: string | null;
  /** 后端声明支持深度问答 */
  deep?: boolean;
  /** 后端声明能把客户端工具的调用交回来执行，见 docs/nestjs-client-tools.md */
  clientTools?: boolean;
  /** 后端支持的深度推理等级列表 */
  reasoningEfforts?: AiReasoningEffort[];
  defaultReasoningEffort?: AiReasoningEffort;
  /** UNAUTHORIZED | AI_NOT_CONFIGURED | GATEWAY_UNAVAILABLE | FORBIDDEN | … */
  reason?: string;
};

export type AiChatMode = "fast" | "deep";

export type AiReasoningEffort = "low" | "high" | "max";

export type AiChatStep = ChatStep;

export type ClientToolSpec = { name: string; description: string; parameters: Record<string, unknown> };
export type ClientToolCall = { id: string; name: string; arguments: Record<string, unknown> };
export type ClientToolResult = { id: string; content: string; status: "done" | "error" | "denied"; label?: string; pageId?: string };

type ProcessResult = {
  steps?: AiChatStep[];
  reasoning?: string;
  timeline?: ProcessItem[];
  durationMs?: number;
};

export type AiChatReply = AiChatResult &
  ProcessResult & {
    sources?: WikiSource[];
    /** 未经出处改写的流式原文，用来解析工具调用 */
    raw?: string;
    toolCalls?: ClientToolCall[];
  };

function requireSession(): RemoteSession {
  const session = loadSession();
  if (!session) {
    throw new Error("UNAUTHORIZED");
  }
  return session;
}

/** 登录失效原样抛出，其余连接问题统一成 GATEWAY_UNAVAILABLE */
function asGatewayError(err: unknown): Error {
  return err instanceof Error && err.message === "UNAUTHORIZED" ? err : new Error("GATEWAY_UNAVAILABLE", { cause: err });
}

function summarizeDocument(document?: EditorJsDocument): string {
  const blocks = document?.blocks ?? [];
  if (blocks.length === 0) {
    return "（当前正文为空）";
  }
  return blocks
    .slice(0, 80)
    .map((block, index) => {
      const data = block.data ?? {};
      if (block.type === "header") {
        return `${index + 1}. [header h${data.level ?? 2}] ${String(data.text ?? "")}`;
      }
      if (block.type === "paragraph") {
        return `${index + 1}. [paragraph] ${String(data.text ?? "").slice(0, 240)}`;
      }
      if (block.type === "list") {
        return `${index + 1}. [list]`;
      }
      if (block.type === "image") {
        const file = data.file as { url?: string } | undefined;
        return `${index + 1}. [image] ${file?.url ?? ""}`;
      }
      if (block.type === "toggle") {
        return `${index + 1}. [toggle] ${String(data.summary ?? "")}`;
      }
      if (block.type === "todo") {
        const lines = (Array.isArray(data.items) ? data.items : [])
          .map((item) => {
            const row = item as { text?: string; status?: string; done?: boolean; start?: string; end?: string };
            const text = String(row.text ?? "").trim();
            const start = String(row.start ?? "").trim();
            const end = String(row.end ?? "").trim();
            if (!text && !start && !end) {
              return "";
            }
            const status =
              row.status === "pending" || row.status === "in_progress" || row.status === "done" || row.status === "cancelled"
                ? row.status
                : row.done
                  ? "done"
                  : "pending";
            const mark = status === "done" ? "x" : status === "cancelled" ? "-" : " ";
            const range = start || end ? ` (${start || "?"}–${end || "?"})` : "";
            return `[${mark}|${status}] ${text}${range}`;
          })
          .filter(Boolean);
        return `${index + 1}. [todo] ${lines.join("; ").slice(0, 2000)}`;
      }
      return `${index + 1}. [${block.type}]`;
    })
    .join("\n");
}

function withDocumentContext(
  messages: AiChatMessage[],
  document?: EditorJsDocument,
): AiChatMessage[] {
  if (!document) {
    return messages;
  }
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") {
    return messages;
  }
  const content = `${last.content}\n\n——\n当前 Editor.js 正文摘要：\n${summarizeDocument(document)}`.slice(
    0,
    8000,
  );
  return [...messages.slice(0, -1), { ...last, content }];
}

function throwFromEnvelope(status: number, json: Envelope<unknown> | null): never {
  const message = String(json?.message ?? json?.code ?? "").trim();
  if (status === 401 || message === "UNAUTHORIZED") {
    throw new Error("UNAUTHORIZED");
  }
  if (status === 403) {
    throw new Error(message || "FORBIDDEN");
  }
  if (message) {
    throw new Error(message);
  }
  throw new Error(t("common.requestFailed", { status }));
}

/**
 * 先看本地登录态；已登录再问 Nest `/wiki/agents/chat/status`。
 * 网络失败返回 reason，不再抛「本地写作接口请重启」。
 */
export async function aiStatus(): Promise<AiStatusResult> {
  const session = loadSession();
  if (!session?.token && !session?.refreshToken) {
    return { enabled: false, reason: "UNAUTHORIZED" };
  }

  let response: Response;
  type StatusData = {
    enabled?: boolean;
    model?: string | null;
    deep?: boolean;
    clientTools?: boolean;
    reasoningEfforts?: unknown;
    defaultReasoningEffort?: unknown;
  };
  let json: Envelope<StatusData> | null;
  try {
    ({ response, json } = await requestAgentsJson<StatusData>(
      "/wiki/agents/chat/status",
      session,
      { method: "GET" },
    ));
  } catch (err) {
    return { enabled: false, reason: asGatewayError(err).message };
  }

  if (response.status === 401) {
    return { enabled: false, reason: "UNAUTHORIZED" };
  }
  if (response.status === 403) {
    return { enabled: false, reason: String(json?.message ?? "FORBIDDEN") };
  }
  if (!response.ok || !json?.success) {
    const message = String(json?.message ?? "").trim();
    return {
      enabled: false,
      reason: message || (response.status === 503 ? "AI_NOT_CONFIGURED" : "GATEWAY_UNAVAILABLE"),
    };
  }

  const enabled = Boolean(json.data?.enabled);
  const readEffort = (value: unknown): AiReasoningEffort | undefined =>
    value === "low" || value === "high" || value === "max" ? value : undefined;
  const reasoningEfforts = Array.isArray(json.data?.reasoningEfforts)
    ? json.data.reasoningEfforts.map(readEffort).filter((item): item is AiReasoningEffort => Boolean(item))
    : undefined;
  const defaultReasoningEffort = readEffort(json.data?.defaultReasoningEffort);
  return {
    enabled,
    model: json.data?.model ?? null,
    deep: Boolean(json.data?.deep),
    clientTools: Boolean(json.data?.clientTools),
    ...(reasoningEfforts?.length ? { reasoningEfforts } : {}),
    ...(defaultReasoningEffort ? { defaultReasoningEffort } : {}),
    reason: enabled ? undefined : "AI_NOT_CONFIGURED",
  };
}

export type AiChatStreamHandlers = {
  onDelta?: (delta: string) => void;
  /** 提问已写入历史，不必等整段回复结束 */
  onConversationId?: (id: string) => void;
  onReasoning?: (text: string) => void;
  onProgress?: (text: string) => void;
  onStep?: (step: AiChatStep) => void;
};

/**
 * Nest 流式聊天（sync:false）。
 * `rag: true` 时网关会再调 `POST /agents/rag/search`，业务须同时开通 agents.chat 与 agents.rag。
 * 「添加到页面」仍用本地 Markdown → Editor.js。
 */
function pickConversationId(value: unknown): string | undefined {
  const id = typeof value === "string" ? value.trim() : "";
  return id || undefined;
}

export async function aiChat(
  input: {
    messages: AiChatMessage[];
    attachments?: AiAttachment[];
    document?: EditorJsDocument;
    system?: string;
    conversationId?: string | null;
    /** 根据 wiki 文档回答。只检索不聊天时不要走这里，改调 rag 接口。 */
    rag?: boolean;
    mode?: AiChatMode;
    reasoningEffort?: AiReasoningEffort;
    pageId?: string | null;
    timeZone?: string;
    locale?: string;
    regenerate?: boolean;
    clientTools?: ClientToolSpec[];
    toolResults?: ClientToolResult[];
    /** 需要未经出处改写的原文 */
    keepRaw?: boolean;
  },
  signal?: AbortSignal,
  handlers?: AiChatStreamHandlers,
): Promise<AiChatReply> {
  const session = requireSession();
  const messages = withDocumentContext(input.messages, input.document);
  for (const item of input.attachments ?? []) {
    if (item.kind === "image" && !/^https?:\/\//i.test(item.url.trim())) {
      throw new Error(t("ai.imageUploadFailed", { name: item.name }));
    }
  }

  let response: Response;
  try {
    response = await requestAgentsStream("/wiki/agents/chat", session, {
      method: "POST",
      body: JSON.stringify({
        sync: false,
        messages,
        attachments: input.attachments,
        system: input.system,
        ...(input.conversationId ? { conversationId: input.conversationId } : {}),
        ...(input.rag ? { rag: true } : {}),
        ...(input.mode === "deep" ? { mode: "deep" } : {}),
        ...(input.mode === "deep" && input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {}),
        ...(input.pageId ? { pageId: input.pageId } : {}),
        ...(input.timeZone ? { timeZone: input.timeZone } : {}),
        ...(input.locale ? { locale: input.locale } : {}),
        ...(input.regenerate ? { regenerate: true } : {}),
        ...(input.clientTools?.length ? { clientTools: input.clientTools } : {}),
        ...(input.toolResults?.length ? { toolResults: input.toolResults } : {}),
      }),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw asGatewayError(err);
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream")) {
    const json = (await response.json().catch(() => null)) as Envelope<{ reply?: string; conversationId?: string; sources?: unknown }> | null;
    if (!response.ok || !json?.success) {
      throwFromEnvelope(response.status, json);
    }
    const reply = String(json.data?.reply ?? "").trim();
    if (!reply) {
      throw new Error("AI_EMPTY");
    }
    handlers?.onDelta?.(reply);
    const sources = readSources(json.data?.sources);
    return { reply, conversationId: pickConversationId(json.data?.conversationId), ...(sources.length ? { sources } : {}) };
  }

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let json: Envelope<unknown> | null;
    try {
      json = text ? (JSON.parse(text) as Envelope<unknown>) : null;
    } catch {
      json = null;
    }
    throwFromEnvelope(response.status, json);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error("GATEWAY_UNAVAILABLE");
  }

  const dec = new TextDecoder();
  let buf = "";
  let reply = "";
  let conversationId = pickConversationId(input.conversationId);
  let sources: WikiSource[] = [];
  let steps: AiChatStep[] = [];
  let reasoning = "";
  let raw = "";
  let timeline: ProcessItem[] = [];
  let durationMs = 0;
  let toolCalls: ClientToolCall[] = [];
  const finish = (text: string): AiChatReply => ({
    reply: text,
    conversationId,
    ...(sources.length ? { sources } : {}),
    ...(steps.length ? { steps } : {}),
    ...(reasoning ? { reasoning } : {}),
    ...(timeline.length ? { timeline } : {}),
    ...(durationMs ? { durationMs } : {}),
    ...(toolCalls.length ? { toolCalls } : {}),
    ...(input.keepRaw && raw.trim() ? { raw: raw.trim() } : {}),
  });

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buf += dec.decode(value, { stream: true });
    const parts = buf.split("\n\n");
    buf = parts.pop() ?? "";
    for (const block of parts) {
      const data = block
        .split("\n")
        .filter((item) => item.startsWith("data:"))
        .map((item) => item.slice(5).trimStart())
        .join("\n")
        .trim();
      if (!data) {
        continue;
      }
      if (data === "[DONE]") {
        return finish(reply.trim() || reply);
      }
      let ev: {
        delta?: string;
        reply?: string;
        error?: string;
        conversationId?: string;
        sources?: unknown;
        reasoning?: string;
        progress?: string;
        step?: unknown;
        steps?: unknown;
        timeline?: unknown;
        durationMs?: unknown;
        toolCalls?: unknown;
      };
      try {
        ev = JSON.parse(data) as typeof ev;
      } catch {
        continue;
      }
      if (ev.error) {
        throw new Error(ev.error);
      }
      if (typeof ev.reasoning === "string" && ev.reasoning && typeof ev.reply !== "string") {
        reasoning += ev.reasoning;
        handlers?.onReasoning?.(ev.reasoning);
      }
      if (typeof ev.progress === "string" && ev.progress) {
        reply = dropProgress(reply, ev.progress);
        raw = dropProgress(raw, ev.progress);
        handlers?.onProgress?.(ev.progress);
      }
      const nextStep = readChatStep(ev.step);
      if (nextStep) {
        steps = upsertStep(steps, nextStep);
        handlers?.onStep?.(nextStep);
      }
      if (typeof ev.delta === "string" && ev.delta) {
        reply += ev.delta;
        raw += ev.delta;
        handlers?.onDelta?.(ev.delta);
      }
      if (typeof ev.reply === "string" && ev.reply) {
        reply = ev.reply;
      }
      if (typeof ev.reasoning === "string" && ev.reasoning && typeof ev.reply === "string") {
        reasoning = ev.reasoning;
      }
      if (typeof ev.reply === "string") {
        timeline = readProcessItems(ev.timeline);
        durationMs = readDuration(ev.durationMs);
        toolCalls = readToolCalls(ev.toolCalls);
        if (toolCalls.length) {
          reply = ev.reply;
        }
      }
      const finalSteps = readSteps(ev.steps);
      if (finalSteps.length) {
        steps = finalSteps;
      }
      const nextConversationId = pickConversationId(ev.conversationId);
      if (nextConversationId) {
        conversationId = nextConversationId;
        handlers?.onConversationId?.(nextConversationId);
      }
      const nextSources = readSources(ev.sources);
      if (nextSources.length) {
        sources = nextSources;
      }
    }
  }

  const trimmed = reply.trim();
  if (!trimmed && !toolCalls.length) {
    throw new Error("AI_EMPTY");
  }
  return finish(trimmed);
}

function readDuration(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function readToolCalls(value: unknown): ClientToolCall[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id || typeof row.name !== "string" || !row.name) {
      return [];
    }
    let args = row.arguments;
    if (typeof args === "string") {
      try {
        args = JSON.parse(args) as unknown;
      } catch {
        args = {};
      }
    }
    return [{ id: row.id, name: row.name, arguments: args && typeof args === "object" ? (args as Record<string, unknown>) : {} }];
  });
}

function readSteps(value: unknown): AiChatStep[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map(readChatStep).filter((item): item is AiChatStep => Boolean(item));
}

function upsertStep(steps: AiChatStep[], step: AiChatStep): AiChatStep[] {
  const index = steps.findIndex((item) => item.id === step.id);
  if (index < 0) {
    return [...steps, step];
  }
  return steps.map((item, i) => (i === index ? step : item));
}

async function agentsJson<T>(path: string, init?: RequestInit): Promise<T> {
  const session = requireSession();
  let response: Response;
  let json: Envelope<T> | null;
  let text: string;
  try {
    ({ response, json, text } = await requestAgentsJson<T>(path, session, init));
  } catch (err) {
    throw asGatewayError(err);
  }
  if (!text) {
    if (response.ok) {
      return undefined as T;
    }
    throwFromEnvelope(response.status, null);
  }
  if (!response.ok || json?.success === false) {
    throwFromEnvelope(response.status, json);
  }
  return json?.data as T;
}

function asRows(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) {
    return data.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
  }
  if (!data || typeof data !== "object") {
    return [];
  }
  const row = data as Record<string, unknown>;
  for (const key of ["items", "list", "conversations", "rows", "records"]) {
    if (Array.isArray(row[key])) {
      return asRows(row[key]);
    }
  }
  return [];
}

function asTime(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  return 0;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export type AgentConversationSummary = {
  id: string;
  title: string;
  preview: string;
  updatedAt: number;
};

export type AgentConversationMessage = ProcessResult & {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachments?: LocalAttachment[];
  sources?: WikiSource[];
};

export type AgentConversationDetail = AgentConversationSummary & {
  messages: AgentConversationMessage[];
};

function mapSummary(row: Record<string, unknown>, fallback: string): AgentConversationSummary | null {
  const id = asText(row.id);
  if (!id) {
    return null;
  }
  const title = asText(row.title) || asText(row.name) || fallback;
  const preview =
    asText(row.preview) || asText(row.lastMessage) || asText(row.lastContent) || asText(row.summary);
  return {
    id,
    title,
    preview,
    updatedAt: asTime(row.updatedAt) || asTime(row.updated_at) || asTime(row.createdAt) || Date.now(),
  };
}

export function mapConversationMessages(data: unknown): AgentConversationDetail["messages"] {
  const source = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { messages?: unknown }).messages)
      ? ((data as { messages: unknown[] }).messages)
      : [];
  const out: AgentConversationDetail["messages"] = [];
  for (const item of source) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const row = item as Record<string, unknown>;
    const role = asText(row.role);
    if (role !== "user" && role !== "assistant") {
      continue;
    }
    const content = asText(row.content);
    const attachments = storedChatAttachments(row.attachments);
    if (!content && !attachments.length) {
      continue;
    }
    const sources = readSources(row.sources);
    const reasoning = asText(row.reasoning);
    const steps = readSteps(row.steps);
    const timeline = readProcessItems(row.timeline);
    const durationMs = readDuration(row.durationMs);
    out.push({
      id: asText(row.id) || `${role}-${out.length}`,
      role,
      content,
      ...(attachments.length ? { attachments } : {}),
      ...(sources.length ? { sources } : {}),
      ...(reasoning ? { reasoning } : {}),
      ...(steps.length ? { steps } : {}),
      ...(timeline.length ? { timeline } : {}),
      ...(durationMs ? { durationMs } : {}),
    });
  }
  return out;
}

export async function listAgentConversations(untitled: string): Promise<AgentConversationSummary[]> {
  const data = await agentsJson<unknown>("/wiki/agents/conversations?page=1&pageSize=50");
  return asRows(data)
    .map((row) => mapSummary(row, untitled))
    .filter((item): item is AgentConversationSummary => Boolean(item))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getAgentConversation(id: string, untitled: string): Promise<AgentConversationDetail> {
  const data = await agentsJson<unknown>(`/wiki/agents/conversations/${encodeURIComponent(id)}`);
  const row = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const summary = mapSummary({ ...row, id: asText(row.id) || id }, untitled) ?? {
    id,
    title: untitled,
    preview: "",
    updatedAt: Date.now(),
  };
  const messages = mapConversationMessages(data);
  const last = [...messages].reverse().find((item) => item.role === "assistant") ?? messages.at(-1);
  return {
    ...summary,
    preview: summary.preview || last?.content.replace(/\s+/g, " ").slice(0, 72) || "",
    messages,
  };
}

export async function deleteAgentConversation(id: string): Promise<void> {
  await agentsJson<unknown>(`/wiki/agents/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export type OcrItem = { url?: string; text?: string; error?: string };

export type OcrFormat = "plain" | "markdown";

/** 把已上传的图片地址交给云端 OCR。markdown 会让服务端按原有版式返回。 */
export async function recognizeImageUrls(urls: string[], format: OcrFormat = "plain"): Promise<OcrItem[]> {
  const data = await agentsJson<{ items?: OcrItem[] }>("/wiki/agents/ocr", {
    method: "POST",
    body: JSON.stringify({ imageUrls: urls, format }),
  });
  return Array.isArray(data?.items) ? data.items : [];
}

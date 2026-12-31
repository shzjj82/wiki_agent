import type { AiAttachment } from "@myblog/shared";
import type { AiChatReply, AiChatStreamHandlers, AiReasoningEffort, ClientToolResult, aiChat } from "@/lib/ai/client";
import {
  appendNote,
  appendReasoning,
  closeProcess,
  dropProgress,
  processReasoning,
  processSteps,
  settleProcess,
  upsertProcessStep,
  type ChatProcessState,
  type ChatStep,
  type ProcessItem,
} from "@/lib/ai/chatProcess";
import type { WikiSource } from "@/lib/ai/sources";
import type { McpCall, McpResult, McpTool } from "./client";
import {
  callLabel,
  deepPrepGuide,
  encodeHandoff,
  encodeMcpResults,
  extractMcpCalls,
  hasMcpCall,
  hideMcpCalls,
  mcpGuide,
  normalizeCall,
  refusedWrite,
  resultPageId,
  stripMcpCalls,
  stripStrayDsml,
  toolsForMode,
  touchedPages,
  wantsWrite,
  withGuide,
  type McpOutcome,
} from "./protocol";

type ChatInput = Parameters<typeof aiChat>[0];

export type TurnSnapshot = { content: string; process: ChatProcessState; chained?: boolean };

export type McpDecision = "deny" | "once" | "turn";

export type McpBridge = {
  tools: McpTool[];
  /** 服务端支持原生的客户端工具调用 */
  native: boolean;
  call: (call: McpCall, signal: AbortSignal) => Promise<McpResult>;
  confirm: (call: McpCall, signal: AbortSignal) => Promise<McpDecision>;
  titleOf?: (id: string) => string | undefined;
  /** 写入前保存编辑器里的草稿，返回 false 表示现在不能写 */
  beforeWrite?: () => Promise<boolean>;
  afterWrite?: (pageIds: string[]) => Promise<void> | void;
};

export type TurnOptions = {
  chat: (input: ChatInput, signal: AbortSignal, handlers: AiChatStreamHandlers) => Promise<AiChatReply>;
  signal: AbortSignal;
  question: string;
  attachments: AiAttachment[];
  conversationId: string | null;
  deep: boolean;
  reasoningEffort?: AiReasoningEffort;
  system: string;
  pageId?: string | null;
  timeZone?: string;
  locale?: string;
  regenerate?: boolean;
  mcp?: McpBridge | null;
  onUpdate: (snapshot: TurnSnapshot) => void;
  onConversationId?: (id: string) => void;
  now?: () => number;
};

export type TurnResult = TurnSnapshot & {
  conversationId?: string;
  sources: WikiSource[];
  reasoning: string;
  steps: ChatStep[];
  chained: boolean;
  /** 后续请求失败时，已经执行过的步骤仍然保留 */
  error?: unknown;
};

export const MAX_TOOL_ROUNDS = 6;
const MAX_CALLS_PER_ROUND = 5;
const FAST_LIMIT = 8000;
const DEEP_LIMIT = 30000;

function abortError(): Error {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

/** 跑完一轮问答：收流、按顺序记录过程，需要时执行 MCP 工具并把结果交回模型。 */
export async function runChatTurn(options: TurnOptions): Promise<TurnResult> {
  const { signal, deep, mcp } = options;
  const now = options.now ?? Date.now;
  const startedAt = now();
  const tools = mcp ? toolsForMode(mcp.tools, deep) : [];
  const native = Boolean(mcp?.native && deep && tools.length);
  const textual = Boolean(mcp && !native && tools.length);
  // 文本方式下，深度模式只负责查资料，工具调用都走能接受 system 的快速通道
  const callTools = textual ? mcp!.tools : tools;
  const guide = textual ? mcpGuide(callTools, { pageId: options.pageId, pageTitle: options.pageId ? mcp!.titleOf?.(options.pageId) : "" }) : "";
  const intent = textual && deep && wantsWrite(options.question);
  let viaDeep = deep;
  /** 交给快速通道接手时先留着深度回答，接手后没有调用就原样返回 */
  let held: { reply: string; sources: WikiSource[]; answerAt: number } | null = null;

  let items: ProcessItem[] = [];
  let content = "";
  let answerAt = 0;
  let waited = 0;
  let conversationId = options.conversationId;
  let chained = false;
  let allowAll = false;
  let serverMs = 0;

  const elapsed = () => Math.max(0, (answerAt || now()) - startedAt - waited);
  const cleanLiveItems = (list: ProcessItem[]): ProcessItem[] =>
    list.flatMap<ProcessItem>((item) => {
      if (item.kind === "step") return [item];
      const text = hideMcpCalls(item.text);
      return text.trim() ? [{ ...item, text }] : [];
    });
  const emit = () => options.onUpdate({ content: held ? "" : hideMcpCalls(content), process: { items: cleanLiveItems(items) }, chained });
  const setStep = (step: ChatStep) => {
    items = upsertProcessStep(items, step);
    emit();
  };

  const execute = async (call: McpCall): Promise<McpOutcome> => {
    const bridge = mcp!;
    const tool = callTools.find((item) => item.name === call.name);
    const step: ChatStep = { id: call.id, tool: call.name, label: callLabel(call, bridge.titleOf), status: "running" };
    const fail = (status: "error" | "denied", text: string, detail?: string): McpOutcome => {
      const done: ChatStep = { ...step, status, ...(detail ? { detail: detail.slice(0, 200) } : {}) };
      setStep(done);
      return { step: done, result: { ok: false, text } };
    };
    if (!tool) {
      return fail("error", `没有可用的工具 ${call.name}`);
    }
    const missing = (tool.inputSchema.required ?? []).filter((key) => call.args[key] === undefined);
    if (missing.length) {
      return fail("error", `缺少参数 ${missing.join("、")}`, `缺少参数 ${missing.join("、")}`);
    }
    if (!tool.readOnly) {
      // 整篇替换每次都要确认
      if (!allowAll || call.name === "update_article") {
        setStep({ ...step, status: "waiting" });
        const askedAt = now();
        const decision = await bridge.confirm(call, signal);
        waited += now() - askedAt;
        if (signal.aborted) {
          throw abortError();
        }
        if (decision === "deny") {
          return fail("denied", "用户拒绝了这次操作，没有执行。");
        }
        allowAll = decision === "turn";
      }
      setStep(step);
      if (bridge.beforeWrite && !(await bridge.beforeWrite().catch(() => false))) {
        const reason = "编辑器里有没保存成功的修改，这次没有写入。";
        return fail("error", reason, reason);
      }
    } else {
      setStep(step);
    }
    if (signal.aborted) {
      throw abortError();
    }
    // 写入一旦发出就不中断，否则文章改了界面却不知道
    const result = await bridge.call(call, tool.readOnly ? signal : new AbortController().signal);
    if (!result.ok) {
      return fail("error", result.text, result.text);
    }
    if (!tool.readOnly) {
      await Promise.resolve(bridge.afterWrite?.(touchedPages(call, result))).catch(() => undefined);
    }
    const pageId = resultPageId(call, result);
    const title = typeof result.data?.title === "string" ? result.data.title.trim() : "";
    const done: ChatStep = { ...step, status: "done", label: title || step.label, ...(pageId ? { pageId } : {}) };
    setStep(done);
    return { step: done, result };
  };

  const base = (): Omit<ChatInput, "messages"> => ({
    conversationId,
    rag: !viaDeep,
    ...(viaDeep
      ? {
          mode: "deep" as const,
          ...(options.reasoningEffort ? { reasoningEffort: options.reasoningEffort } : {}),
          pageId: options.pageId,
          timeZone: options.timeZone,
          locale: options.locale,
        }
      : { system: guide ? `${options.system}\n\n${guide}` : options.system }),
    ...(textual ? { keepRaw: true } : {}),
    ...(native
      ? { clientTools: tools.map((tool) => ({ name: tool.name, description: tool.description, parameters: { type: "object", ...tool.inputSchema } })) }
      : {}),
  });

  const done = (reply: string, sources: WikiSource[], error?: unknown): TurnResult => {
    const settled = closeProcess(items, error ? "error" : "done");
    return {
      content: reply,
      process: { items: settled, ...(settled.length ? { durationMs: (!waited && serverMs) || elapsed() } : {}) },
      ...(conversationId ? { conversationId } : {}),
      sources,
      reasoning: processReasoning(settled),
      steps: processSteps(settled),
      chained,
      ...(error ? { error } : {}),
    };
  };

  const prep = intent ? deepPrepGuide() : "";
  let message = prep ? withGuide(options.question.slice(0, DEEP_LIMIT - prep.length - 40), prep) : options.question;
  let toolResults: ClientToolResult[] | undefined;
  // 服务端重新回答会沿用上一条提问。要写入时重新发一遍，带上这次的说明
  let regenerate = Boolean(deep && options.regenerate && !intent);

  const keepHeld = (): TurnResult => {
    const kept = held!;
    held = null;
    answerAt = kept.answerAt;
    return done(kept.reply, kept.sources);
  };

  for (let round = 0; ; round += 1) {
    const earlier = items;
    let current: ProcessItem[] = [];
    content = "";
    answerAt = 0;
    const sync = () => {
      items = [...earlier, ...current];
      emit();
    };
    let result: AiChatReply;
    try {
      result = await options.chat(
        {
          ...base(),
          messages: [{ role: "user", content: message }],
          attachments: round === 0 ? options.attachments : [],
          ...(round > 0 && !viaDeep ? { rag: false } : {}),
          ...(regenerate ? { regenerate: true } : {}),
          ...(toolResults ? { toolResults } : {}),
        },
        signal,
        {
          onConversationId: (id) => {
            conversationId = id;
            options.onConversationId?.(id);
          },
          onDelta: (delta) => {
            if (!answerAt && delta.trim()) {
              answerAt = now();
            }
            content += delta;
            if (!held) {
              emit();
            }
          },
          onReasoning: (text) => {
            current = appendReasoning(current, stripStrayDsml(text));
            sync();
          },
          onProgress: (text) => {
            content = dropProgress(content, text);
            answerAt = 0;
            current = appendNote(current, stripMcpCalls(text));
            sync();
          },
          onStep: (step) => {
            if (content.trim()) {
              current = appendNote(current, stripMcpCalls(content));
              content = "";
            }
            answerAt = 0;
            current = upsertProcessStep(current, step);
            sync();
          },
        },
      );
    } catch (err) {
      if (signal.aborted || round === 0) {
        throw err;
      }
      items = earlier;
      return held ? keepHeld() : done("", [], err);
    }
    regenerate = false;
    conversationId = result.conversationId ?? conversationId;
    serverMs = result.durationMs ?? 0;
    // 原生续跑时服务端给的是整轮的完整过程
    const rawItems = native && result.timeline?.length ? result.timeline : [...earlier, ...settleProcess(current, result)];
    items = rawItems.flatMap<ProcessItem>((item) => {
      if (item.kind === "step") {
        return [item];
      }
      const cleaned = item.kind === "note" ? stripMcpCalls(item.text) : stripStrayDsml(item.text);
      return cleaned.trim() ? [{ ...item, text: cleaned }] : [];
    });

    let calls: McpCall[] = [];
    let invalid: string[] = [];
    let reply = result.reply.trim();
    if (native) {
      calls = (result.toolCalls ?? []).map((call) => normalizeCall(call.id, call.name, call.arguments, tools) ?? { id: call.id, name: call.name, args: {} });
      reply = stripMcpCalls(reply);
    } else if (textual) {
      // 最终回答被整段换掉（例如没过审核）时，不能执行流式里收到的调用
      const trusted = hasMcpCall(reply) || reply.includes("{{cite:");
      const source = trusted && hasMcpCall(result.raw) ? result.raw! : reply;
      const parsed = extractMcpCalls(source, callTools, `mcp_${startedAt.toString(36)}_${round}`);
      calls = parsed.calls;
      invalid = parsed.invalid;
      reply = calls.length || invalid.length ? parsed.text : stripMcpCalls(reply);
    } else {
      reply = stripMcpCalls(reply);
    }

    if (!calls.length && !invalid.length) {
      if (held) {
        items = earlier;
        return keepHeld();
      }
      if (textual && viaDeep && (intent || refusedWrite(reply))) {
        held = { reply, sources: result.sources ?? [], answerAt };
        viaDeep = false;
        chained = true;
        message = encodeHandoff();
        emit();
        continue;
      }
      return done(reply, result.sources ?? []);
    }
    held = null;
    if (round >= MAX_TOOL_ROUNDS) {
      return done(reply, result.sources ?? []);
    }

    answerAt = 0;
    content = "";
    chained = chained || textual;
    if (!(native && result.timeline?.length)) {
      items = appendNote(items, reply);
    }
    emit();

    const outcomes: McpOutcome[] = [];
    const batch = native ? calls : calls.slice(0, MAX_CALLS_PER_ROUND);
    for (const call of batch) {
      outcomes.push(await execute(call));
      if (signal.aborted) {
        throw abortError();
      }
    }
    if (native) {
      toolResults = outcomes.map(({ step, result: output }) => ({
        id: step.id,
        content: (output.data ? JSON.stringify(output.data) : output.text).slice(0, 16000),
        status: step.status === "denied" ? "denied" : output.ok ? "done" : "error",
        ...(step.label ? { label: step.label } : {}),
        ...(step.pageId ? { pageId: step.pageId } : {}),
      }));
    } else {
      viaDeep = false;
      message = encodeMcpResults(outcomes, invalid, { limit: FAST_LIMIT, last: round + 1 >= MAX_TOOL_ROUNDS });
    }
  }
}

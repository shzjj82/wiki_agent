import { processReasoning, processSteps, readProcessItems, type ChatProcessState, type ChatStep } from "@/lib/ai/chatProcess";

/**
 * 服务端历史只给汇总后的思考和步骤。本机记下最近几轮的先后顺序和耗时，
 * 重新打开会话时还能按原来的顺序看。
 */
const KEY = "editor:wiki-chat-process";
const MAX_ENTRIES = 30;
const MAX_CHARS = 12000;

type Entry = { conversationId: string; sign: string; items: unknown; durationMs?: number };

function compact(text: string): string {
  return text.replace(/\s+/g, "");
}

/** 正文会被改写成出处标记，所以用步骤 id 或思考开头来认同一轮 */
function signOf(reasoning: string | undefined, steps: ChatStep[] | undefined): string {
  if (steps?.length) {
    return `s:${steps.map((step) => step.id).join(",")}`;
  }
  const head = compact(reasoning ?? "").slice(0, 80);
  return head ? `r:${head}` : "";
}

function read(): Entry[] {
  try {
    const rows = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(rows) ? (rows as Entry[]) : [];
  } catch {
    return [];
  }
}

function write(rows: Entry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(rows.slice(-MAX_ENTRIES)));
  } catch {
    /* 存不下就按服务端的汇总显示 */
  }
}

export function rememberProcess(conversationId: string, state: ChatProcessState) {
  const sign = signOf(processReasoning(state.items), processSteps(state.items));
  if (!sign) {
    return;
  }
  const texts = state.items.filter((item) => item.kind !== "step").length || 1;
  const each = Math.max(400, Math.floor(MAX_CHARS / texts));
  const items = state.items.map((item) => (item.kind === "step" || item.text.length <= each ? item : { ...item, text: `${item.text.slice(0, each)}…` }));
  const rows = read().filter((row) => !(row.conversationId === conversationId && row.sign === sign));
  write([...rows, { conversationId, sign, items, durationMs: state.durationMs }]);
}

export function recallProcess(conversationId: string, reasoning: string | undefined, steps: ChatStep[] | undefined): ChatProcessState | null {
  const sign = signOf(reasoning, steps);
  if (!sign) {
    return null;
  }
  const row = read().find((item) => item.conversationId === conversationId && item.sign === sign);
  const items = row ? readProcessItems(row.items) : [];
  return items.length ? { items, ...(row?.durationMs ? { durationMs: row.durationMs } : {}) } : null;
}

export function forgetProcess(conversationId: string) {
  const rows = read();
  const kept = rows.filter((row) => row.conversationId !== conversationId);
  if (kept.length !== rows.length) {
    write(kept);
  }
}

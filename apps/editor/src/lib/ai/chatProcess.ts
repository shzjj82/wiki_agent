/** 一轮回答里按发生顺序排好的思考、进展说明和工具调用。 */

export type ChatStepStatus = "running" | "waiting" | "done" | "error" | "denied" | "stopped";

export type ChatStep = {
  id: string;
  tool: string;
  label: string;
  status: ChatStepStatus;
  /** 这一步写入或读取的文章，点开可以跳过去 */
  pageId?: string;
  /** 失败原因等补充说明 */
  detail?: string;
};

export type ProcessItem =
  | { kind: "reasoning"; text: string }
  | { kind: "note"; text: string }
  | { kind: "step"; step: ChatStep };

export type ChatProcessState = {
  items: ProcessItem[];
  /** 从提问到开始给出最终回答的耗时 */
  durationMs?: number;
  stopped?: boolean;
};

const STATUSES = new Set<string>(["running", "waiting", "done", "error", "denied", "stopped"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readChatStep(value: unknown): ChatStep | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const row = value as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : "";
  const tool = typeof row.tool === "string" ? row.tool : "";
  const status = typeof row.status === "string" && STATUSES.has(row.status) ? (row.status as ChatStepStatus) : null;
  if (!id || !tool || !status) {
    return null;
  }
  return {
    id,
    tool,
    label: typeof row.label === "string" ? row.label : tool,
    status,
    ...(typeof row.pageId === "string" && row.pageId ? { pageId: row.pageId } : {}),
    ...(typeof row.detail === "string" && row.detail ? { detail: row.detail } : {}),
  };
}

export function readProcessItems(value: unknown): ProcessItem[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const items: ProcessItem[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") {
      continue;
    }
    const row = raw as Record<string, unknown>;
    if ((row.kind === "reasoning" || row.kind === "note") && typeof row.text === "string" && row.text.trim()) {
      items.push({ kind: row.kind, text: row.text });
    } else if (row.kind === "step") {
      const step = readChatStep(row.step);
      if (step) {
        items.push({ kind: "step", step });
      }
    }
  }
  return items;
}

export function appendReasoning(items: ProcessItem[], text: string): ProcessItem[] {
  if (!text) {
    return items;
  }
  const last = items[items.length - 1];
  if (last?.kind === "reasoning") {
    return [...items.slice(0, -1), { kind: "reasoning", text: last.text + text }];
  }
  return text.trim() ? [...items, { kind: "reasoning", text: text.trimStart() }] : items;
}

export function appendNote(items: ProcessItem[], text: string): ProcessItem[] {
  const note = text.trim();
  return note ? [...items, { kind: "note", text: note }] : items;
}

export function upsertProcessStep(items: ProcessItem[], step: ChatStep): ProcessItem[] {
  const index = items.findIndex((item) => item.kind === "step" && item.step.id === step.id);
  if (index < 0) {
    return [...items, { kind: "step", step }];
  }
  return items.map((item, i) => (i === index && item.kind === "step" ? { kind: "step", step: { ...item.step, ...step } } : item));
}

export function processSteps(items: ProcessItem[]): ChatStep[] {
  return items.flatMap((item) => (item.kind === "step" ? [item.step] : []));
}

export function processReasoning(items: ProcessItem[]): string {
  return items.flatMap((item) => (item.kind === "reasoning" && item.text.trim() ? [item.text.trim()] : [])).join("\n\n");
}

/**
 * 服务端把这一段正文改记为进展时，从回答里拿掉。
 * 进展是去掉首尾空白的，流式正文可能还带着结尾换行。
 */
export function dropProgress(content: string, progress: string): string {
  const body = content.trimEnd();
  const note = progress.trim();
  if (note && body.endsWith(note)) {
    return body.slice(0, -note.length).trimEnd();
  }
  // 对不上时这一段正文同样属于过程，留在回答里会重复出现
  return note ? "" : content;
}

/** 只有汇总数据时的兜底顺序：先思考，再工具。 */
export function fallbackProcess(reasoning: string | undefined, steps: ChatStep[] | undefined): ProcessItem[] {
  return [
    ...(reasoning?.trim() ? [{ kind: "reasoning" as const, text: reasoning.trim() }] : []),
    ...(steps ?? []).map((step) => ({ kind: "step" as const, step })),
  ];
}

/**
 * 收尾时以流式收到的顺序为准。服务端最终给的思考只留前 4000 字，
 * 不能拿它覆盖已经收到的完整内容。
 */
export function settleProcess(
  items: ProcessItem[],
  final: { reasoning?: string; steps?: ChatStep[]; timeline?: ProcessItem[] },
): ProcessItem[] {
  if (final.timeline?.length) {
    return final.timeline;
  }
  let next = items;
  if (final.reasoning?.trim() && !next.some((item) => item.kind === "reasoning")) {
    next = [{ kind: "reasoning", text: final.reasoning.trim() }, ...next];
  }
  for (const step of final.steps ?? []) {
    next = upsertProcessStep(next, step);
  }
  return closeProcess(next, "done");
}

/** 这一轮结束后，没走完的步骤不能一直转圈。 */
export function closeProcess(items: ProcessItem[], status: "done" | "stopped" | "error"): ProcessItem[] {
  return items
    .filter((item) => item.kind === "step" || item.text.trim())
    .map((item) => {
      if (item.kind !== "step") {
        return { ...item, text: item.text.trim() };
      }
      return item.step.status === "running" || item.step.status === "waiting" ? { kind: "step", step: { ...item.step, status } } : item;
    });
}

/** 步骤后面的说明。工具名本身和文章 id 对用户没有意义。 */
export function stepDetailLabel(step: ChatStep, titleOf?: (id: string) => string | undefined): string {
  const label = step.label.trim();
  if (!label || label === step.tool) {
    return step.pageId ? (titleOf?.(step.pageId) ?? "") : "";
  }
  if (UUID.test(label)) {
    return titleOf?.(label) ?? "";
  }
  return label;
}

export function stepPageId(step: ChatStep): string | undefined {
  if (step.pageId) {
    return step.pageId;
  }
  return UUID.test(step.label.trim()) ? step.label.trim() : undefined;
}

/** 折叠时露出的一行思考摘要 */
export function reasoningPreview(text: string, fromEnd = false): string {
  const lines = text
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/, "")
        .replace(/[*`]+/g, "")
        .trim(),
    )
    .filter(Boolean);
  return (fromEnd ? lines[lines.length - 1] : lines[0]) ?? "";
}

export function splitDuration(ms: number): { minutes: number; seconds: number } {
  const total = Math.max(1, Math.round(ms / 1000));
  return { minutes: Math.floor(total / 60), seconds: total % 60 };
}

import { beforeEach, describe, expect, it } from "vitest";
import {
  appendReasoning,
  closeProcess,
  dropProgress,
  reasoningPreview,
  settleProcess,
  splitDuration,
  stepDetailLabel,
  stepPageId,
  upsertProcessStep,
  type ChatStep,
  type ProcessItem,
} from "@/lib/ai/chatProcess";
import { detailToThread } from "@/lib/ai/wikiChatHistory";
import { forgetProcess, rememberProcess } from "@/store/chatProcessCache";

const step: ChatStep = { id: "c1", tool: "search_articles", label: "发布", status: "done" };
const pageId = "123e4567-e89b-12d3-a456-426614174000";

describe("chat process", () => {
  beforeEach(() => localStorage.clear());

  it("keeps reasoning and steps in arrival order", () => {
    let items: ProcessItem[] = appendReasoning([], "\n先");
    items = appendReasoning(items, "搜一下");
    items = upsertProcessStep(items, { ...step, status: "running" });
    items = upsertProcessStep(items, step);
    items = appendReasoning(items, "再核对");
    expect(items).toEqual([{ kind: "reasoning", text: "先搜一下" }, { kind: "step", step }, { kind: "reasoning", text: "再核对" }]);
  });

  it("removes progress text even with trailing whitespace", () => {
    expect(dropProgress("我先查一下。\n\n", "我先查一下。")).toBe("");
    expect(dropProgress("", "")).toBe("");
  });

  it("does not replace streamed reasoning with the truncated summary", () => {
    const items: ProcessItem[] = [{ kind: "reasoning", text: "完整的思考内容" }, { kind: "step", step }];
    expect(settleProcess(items, { reasoning: "完整", steps: [step] })).toEqual(items);
    expect(settleProcess([], { reasoning: "只有汇总", steps: [step] })).toEqual([{ kind: "reasoning", text: "只有汇总" }, { kind: "step", step }]);
  });

  it("closes unfinished steps", () => {
    expect(closeProcess([{ kind: "step", step: { ...step, status: "waiting" } }], "stopped")).toEqual([
      { kind: "step", step: { ...step, status: "stopped" } },
    ]);
  });

  it("hides tool names and resolves page ids", () => {
    expect(stepDetailLabel({ ...step, label: "search_articles" })).toBe("");
    const listed: ChatStep = { ...step, tool: "list_articles", label: pageId };
    expect(stepDetailLabel(listed, () => "手册")).toBe("手册");
    expect(stepDetailLabel(listed)).toBe("");
    expect(stepPageId(listed)).toBe(pageId);
  });

  it("formats previews and durations", () => {
    expect(reasoningPreview("\n## **分析**\n- 第二行")).toBe("分析");
    expect(reasoningPreview("第一行\n- 第二行", true)).toBe("第二行");
    expect(splitDuration(200)).toEqual({ minutes: 0, seconds: 1 });
    expect(splitDuration(65_000)).toEqual({ minutes: 1, seconds: 5 });
  });

  it("restores the remembered order when reopening a conversation", () => {
    const items: ProcessItem[] = [{ kind: "step", step }, { kind: "reasoning", text: "查完再想" }];
    rememberProcess("t1", { items, durationMs: 4000 });
    const detail = {
      id: "t1",
      title: "发布",
      preview: "",
      updatedAt: 1,
      messages: [
        { id: "u", role: "user" as const, content: "问" },
        { id: "a", role: "assistant" as const, content: "答", reasoning: "查完再想", steps: [step] },
      ],
    };
    expect(detailToThread(detail).bubbles[1]?.process).toEqual({ items, durationMs: 4000 });
    forgetProcess("t1");
    expect(detailToThread(detail).bubbles[1]?.process?.items[0]?.kind).toBe("reasoning");
  });
});

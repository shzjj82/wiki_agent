import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiChatReply, AiChatStreamHandlers } from "@/lib/ai/client";
import type { McpTool } from "@/lib/ai/mcp/client";
import {
  decodeMcpResults,
  encodeHandoff,
  encodeMcpResults,
  extractMcpCalls,
  hideMcpCalls,
  isHandoff,
  refusedWrite,
  stripGuideFromTitle,
  wantsWrite,
  withGuide,
} from "@/lib/ai/mcp/protocol";
import { runChatTurn, type McpBridge, type TurnOptions } from "@/lib/ai/mcp/turn";
import { detailToThread, summaryToThread } from "@/lib/ai/wikiChatHistory";
import { rememberProcess } from "@/store/chatProcessCache";

const str = { type: "string" };
const tools: McpTool[] = [
  { name: "create_article", description: "新建", readOnly: false, inputSchema: { properties: { markdown: str, title: str, parent_id: str }, required: ["markdown"] } },
  { name: "append_article", description: "追加", readOnly: false, inputSchema: { properties: { id: str, markdown: str }, required: ["id", "markdown"] } },
  {
    name: "update_article",
    description: "替换",
    readOnly: false,
    inputSchema: { properties: { id: str, markdown: str, force: { type: "boolean" } }, required: ["id", "markdown"] },
  },
  { name: "search_articles", description: "搜索", readOnly: true, inputSchema: { properties: { query: str, limit: { type: "integer" } }, required: ["query"] } },
];

type Script = AiChatReply | Error | ((handlers: AiChatStreamHandlers) => AiChatReply);
type Input = Parameters<TurnOptions["chat"]>[0];

function fakeChat(script: Script[]) {
  const inputs: Input[] = [];
  const chat: TurnOptions["chat"] = async (input, _signal, handlers) => {
    inputs.push(input);
    const next = script.shift();
    if (!next) throw new Error("unexpected request");
    if (next instanceof Error) throw next;
    handlers.onConversationId?.("conv");
    if (typeof next === "function") return next(handlers);
    handlers.onDelta?.(next.reply);
    return { conversationId: "conv", ...next };
  };
  return { chat, inputs };
}

function bridge(over: Partial<McpBridge> = {}): McpBridge {
  return {
    tools,
    native: false,
    call: vi.fn(async () => ({ ok: true, text: "", data: { id: "p1", title: "Redis 入门" } })),
    confirm: vi.fn(async () => "once" as const),
    ...over,
  };
}

function run(script: Script[], over: Partial<TurnOptions> = {}) {
  const { chat, inputs } = fakeChat(script);
  const mcp = over.mcp === undefined ? bridge() : over.mcp;
  const promise = runChatTurn({
    chat,
    signal: new AbortController().signal,
    question: "新建一篇 Redis 文章",
    attachments: [],
    conversationId: null,
    deep: false,
    system: "sys",
    onUpdate: () => undefined,
    ...over,
    mcp,
  });
  return { promise, inputs, mcp: mcp! };
}

const create = '我来新建。\n<mcp_call tool="create_article" title="Redis 入门">\n## 简介\n内存数据库\n</mcp_call>';

describe("mcp text protocol", () => {
  it("parses attribute and JSON calls and drops unknown args", () => {
    const parsed = extractMcpCalls(`${create}\n<mcp_call>{"name":"search_articles","arguments":{"query":"redis","limit":"3","x":1}}</mcp_call>`, tools);
    expect(parsed.text).toBe("我来新建。");
    expect(parsed.calls.map((call) => call.args)).toEqual([{ title: "Redis 入门", markdown: "## 简介\n内存数据库" }, { query: "redis", limit: 3 }]);
  });

  it("unwraps fenced calls and rejects truncated ones", () => {
    const fenced = extractMcpCalls('好\n```xml\n<mcp_call tool="search_articles" query="a" />\n```', tools);
    expect(fenced.text).toBe("好");
    expect(fenced.calls).toHaveLength(1);
    const cut = extractMcpCalls('好\n<mcp_call tool="create_article">\n半截', tools);
    expect(cut).toMatchObject({ text: "好", calls: [] });
    expect(cut.invalid).toHaveLength(1);
  });

  it("hides partial tags while streaming", () => {
    expect(hideMcpCalls("好的<mcp_c")).toBe("好的");
    expect(hideMcpCalls('好的\n<mcp_call tool="x">正文')).toBe("好的");
    expect(hideMcpCalls("a < b")).toBe("a < b");
    expect(hideMcpCalls("好的<｜｜DSML")).toBe("好的");
    expect(hideMcpCalls("好的\n```xml\n<｜｜DSML")).toBe("好的");
    expect(hideMcpCalls("好的\n<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name=\"create_article\">")).toBe("好的");
    expect(hideMcpCalls("好的\n</｜｜DSML｜｜ parameter>\n</｜｜DSML｜｜ invoke>")).toBe("好的");
  });

  it("parses DeepSeek DSML calls in single-pipe, double-pipe, bare-invoke, and hybrid forms", () => {
    const dsmlDouble = [
      "我来帮你新建这篇文章。",
      "<｜｜DSML｜｜ calls>",
      '<｜｜DSML｜｜ invoke name="create_article">',
      '<｜｜DSML｜｜ parameter name="title" string="true">Redis 入门</｜｜DSML｜｜ parameter>',
      '<｜｜DSML｜｜ parameter name="markdown" string="true">',
      "## 简介",
      "",
      "Redis 是内存数据库，a < b。",
      "</｜｜DSML｜｜ parameter>",
      "</｜｜DSML｜｜ invoke>",
      "</｜｜DSML｜｜ calls>",
    ].join("\n");
    const parsedDouble = extractMcpCalls(dsmlDouble, tools);
    expect(parsedDouble.text).toBe("我来帮你新建这篇文章。");
    expect(parsedDouble.invalid).toEqual([]);
    expect(parsedDouble.calls).toEqual([
      {
        id: "mcp_1",
        name: "create_article",
        args: { title: "Redis 入门", markdown: "## 简介\n\nRedis 是内存数据库，a < b。" },
      },
    ]);

    const dsmlSingle = [
      "先查一下。",
      "<｜DSML｜function_calls>",
      '<｜DSML｜invoke name="search_articles">',
      '<｜DSML｜parameter name="query" string="true">redis</｜DSML｜parameter>',
      '<｜DSML｜parameter name="limit" string="false">5</｜DSML｜parameter>',
      "</｜DSML｜invoke>",
      '<｜DSML｜invoke name="deepseek_web_search">',
      '<｜DSML｜parameter name="query" string="true">ignore</｜DSML｜parameter>',
      "</｜DSML｜invoke>",
      "</｜DSML｜calls>",
    ].join("\n");
    const parsedSingle = extractMcpCalls(dsmlSingle, tools);
    expect(parsedSingle.text).toBe("先查一下。");
    expect(parsedSingle.invalid).toEqual([]);
    expect(parsedSingle.calls).toEqual([{ id: "mcp_1", name: "search_articles", args: { query: "redis", limit: 5 } }]);

    const hybrid = '好的\n<mcp_call tool="create_article" title="测试">\n## 内容\n</｜｜DSML｜｜ parameter>\n</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>';
    const parsedHybrid = extractMcpCalls(hybrid, tools);
    expect(parsedHybrid.text).toBe("好的");
    expect(parsedHybrid.calls).toEqual([{ id: "mcp_1", name: "create_article", args: { title: "测试", markdown: "## 内容" } }]);

    const stray = "这是普通回答。\n</｜｜DSML｜｜ parameter>\n</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>";
    const parsedStray = extractMcpCalls(stray, tools);
    expect(parsedStray).toEqual({ text: "这是普通回答。", calls: [], invalid: [] });

    // 真实复现 1：<mcp_call> 结尾混入 </｜｜DSML｜｜ parameter> + <｜｜DSML｜｜ parameter name="title"> + </｜｜DSML｜｜ calls>（无 </mcp_call>）
    const mixedParams = [
      "我来帮你新建这篇文章。",
      '<mcp_call tool="create_article">',
      "## 模型家族",
      "DeepSeek-V3 与 R1。",
      "</｜｜DSML｜｜ parameter>",
      '<｜｜DSML｜｜ parameter name="title" string="true">DeepSeek 概览：模型家族、关键技术与人机协作定位</｜｜DSML｜｜ parameter>',
      "</｜｜DSML｜｜ calls>",
    ].join("\n");
    const parsedMixed = extractMcpCalls(mixedParams, tools);
    expect(parsedMixed.text).toBe("我来帮你新建这篇文章。");
    expect(parsedMixed.invalid).toEqual([]);
    expect(parsedMixed.calls).toEqual([
      {
        id: "mcp_1",
        name: "create_article",
        args: {
          title: "DeepSeek 概览：模型家族、关键技术与人机协作定位",
          markdown: "## 模型家族\nDeepSeek-V3 与 R1。",
        },
      },
    ]);

    // 真实复现 2：<mcp_call> ... </mcp_call> 正文内部夹带 DSML 闭合和参数标签
    const embeddedInMcp = `${mixedParams}\n</mcp_call>`;
    const parsedEmbedded = extractMcpCalls(embeddedInMcp, tools);
    expect(parsedEmbedded.text).toBe("我来帮你新建这篇文章。");
    expect(parsedEmbedded.calls).toEqual([
      {
        id: "mcp_1",
        name: "create_article",
        args: {
          title: "DeepSeek 概览：模型家族、关键技术与人机协作定位",
          markdown: "## 模型家族\nDeepSeek-V3 与 R1。",
        },
      },
    ]);

    // 真实复现 3：DSML calls 省略了 </｜｜DSML｜｜ invoke>，直接以 </｜｜DSML｜｜ calls> 结尾
    const missingCloseInvoke = [
      "开始写入。",
      "<｜｜DSML｜｜ calls>",
      '<｜｜DSML｜｜ invoke name="create_article">',
      '<｜｜DSML｜｜ parameter name="markdown" string="true">## 简介\n正文</｜｜DSML｜｜ parameter>',
      '<｜｜DSML｜｜ parameter name="title" string="true">DeepSeek 概览：模型家族、关键技术与人机协作定位</｜｜DSML｜｜ parameter>',
      "</｜｜DSML｜｜ calls>",
    ].join("\n");
    const parsedMissingInvoke = extractMcpCalls(missingCloseInvoke, tools);
    expect(parsedMissingInvoke.text).toBe("开始写入。");
    expect(parsedMissingInvoke.invalid).toEqual([]);
    expect(parsedMissingInvoke.calls).toEqual([
      {
        id: "mcp_1",
        name: "create_article",
        args: {
          title: "DeepSeek 概览：模型家族、关键技术与人机协作定位",
          markdown: "## 简介\n正文",
        },
      },
    ]);

    // 真实复现 4：纯文本结尾残留整段 </｜｜DSML｜｜ parameter> + <｜｜DSML｜｜ parameter ...> + </｜｜DSML｜｜ calls>
    const strayWithParam = [
      "已完成整理。",
      "</｜｜DSML｜｜ parameter>",
      '<｜｜DSML｜｜ parameter name="title" string="true">DeepSeek 概览：模型家族、关键技术与人机协作定位</｜｜DSML｜｜ parameter>',
      "</｜｜DSML｜｜ calls>",
    ].join("\n");
    expect(extractMcpCalls(strayWithParam, tools)).toEqual({ text: "已完成整理。", calls: [], invalid: [] });
    expect(hideMcpCalls(strayWithParam)).toBe("已完成整理。");
  });

  it("keeps encoded results within the limit", () => {
    const step = { id: "s", tool: "search_articles", label: "q", status: "done" as const };
    const text = encodeMcpResults([{ step, result: { ok: true, text: "x".repeat(20000) } }], [], { limit: 8000, last: false });
    expect(text.length).toBeLessThanOrEqual(8000);
    expect(decodeMcpResults(text)).toEqual([step]);
    expect(isHandoff(encodeHandoff())).toBe(true);
  });

  it("recognizes write requests", () => {
    for (const ask of ["用 Markdown 新建一篇测试文章", "给我写一篇关于 redis 的文章", "把这段追加到《周报》里", "帮我保存到知识库", "修改这篇文章的标题", "Create a new page about Redis"]) {
      expect(wantsWrite(ask), ask).toBe(true);
    }
    for (const ask of ["发布流程是什么", "如何新建文章", "这周有哪些待办", "总结一下这篇文章"]) {
      expect(wantsWrite(ask), ask).toBe(false);
    }
    expect(refusedWrite("抱歉，我现在只能查阅文章。")).toBe(true);
    expect(refusedWrite("发布分三步。")).toBe(false);
  });

  it("cleans truncated guides from titles", () => {
    const title = withGuide("新建一篇关于发布流程和回滚步骤的说明文档给新同事看", "说明").replace(/\s+/g, " ").slice(0, 32);
    expect(stripGuideFromTitle(title)).toBe("新建一篇关于发布流程和回滚步骤的说明文档给新同事看");
    expect(summaryToThread({ id: "1", title, preview: "", updatedAt: 1 }).title).not.toContain("<");
  });
});

describe("runChatTurn", () => {
  beforeEach(() => localStorage.clear());

  it("records the deep process in order", async () => {
    const step = { id: "c1", tool: "search_articles", label: "发布", status: "done" as const };
    const { promise, inputs } = run(
      [
        (h) => {
          h.onReasoning?.("先搜");
          h.onDelta?.("我查一下\n");
          h.onProgress?.("我查一下");
          h.onStep?.(step);
          h.onReasoning?.("够了");
          h.onDelta?.("答案");
          return { reply: "答案", reasoning: "先搜够了", steps: [step] };
        },
      ],
      { deep: true, question: "发布流程是什么" },
    );
    const result = await promise;
    expect(inputs[0]?.messages[0]?.content).toBe("发布流程是什么");
    expect(result.content).toBe("答案");
    expect(result.process.items.map((item) => item.kind)).toEqual(["reasoning", "note", "step", "reasoning"]);
    expect(result.process.durationMs).toBeDefined();
  });

  it("executes a confirmed write and feeds the result back", async () => {
    const afterWrite = vi.fn();
    const { promise, inputs, mcp } = run([{ reply: create }, { reply: "建好了" }], { mcp: bridge({ afterWrite }) });
    const result = await promise;
    expect(inputs[0]?.system).toContain("create_article");
    expect(inputs[1]).toMatchObject({ conversationId: "conv", rag: false });
    expect(mcp.call).toHaveBeenCalledOnce();
    expect(afterWrite).toHaveBeenCalledWith(["p1"]);
    expect(result).toMatchObject({ content: "建好了", chained: true });
    expect(result.steps[0]).toMatchObject({ status: "done", pageId: "p1" });

    rememberProcess("conv", result.process);
    const thread = detailToThread({
      id: "conv",
      title: "t",
      preview: "",
      updatedAt: 1,
      messages: [
        { id: "1", role: "user", content: "新建一篇 Redis 文章" },
        { id: "2", role: "assistant", content: create },
        { id: "3", role: "user", content: inputs[1]!.messages[0]!.content },
        { id: "4", role: "assistant", content: "建好了" },
      ],
    });
    expect(thread.bubbles).toHaveLength(2);
    expect(thread.bubbles[1]).toMatchObject({ content: "建好了", chained: true });
    expect(thread.bubbles[1]?.process?.items).toEqual(result.process.items);
  });

  it("does not write when denied or when the draft cannot be saved", async () => {
    const denied = run([{ reply: create }, { reply: "好的" }], { mcp: bridge({ confirm: async () => "deny" }) });
    expect((await denied.promise).steps[0]?.status).toBe("denied");
    expect(denied.mcp.call).not.toHaveBeenCalled();

    const blocked = run([{ reply: create }, { reply: "没写成" }], { mcp: bridge({ beforeWrite: async () => false }) });
    expect((await blocked.promise).steps[0]?.status).toBe("error");
    expect(blocked.mcp.call).not.toHaveBeenCalled();
  });

  it("always confirms full replacement", async () => {
    const replace = '<mcp_call tool="update_article" id="p1">新正文</mcp_call>';
    const confirm = vi.fn(async () => "turn" as const);
    await run([{ reply: `${create}\n${create}\n${replace}` }, { reply: "完成" }], { mcp: bridge({ confirm }) }).promise;
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("keeps executed steps when the follow-up fails", async () => {
    const result = await run([{ reply: create }, new Error("AI_TIMEOUT")]).promise;
    expect(result.steps).toHaveLength(1);
    expect(result.error).toBeInstanceOf(Error);
  });

  it("ignores streamed calls when the final reply was replaced", async () => {
    const { promise, mcp } = run([{ reply: "没有通过审核", raw: create }]);
    expect((await promise).content).toBe("没有通过审核");
    expect(mcp.call).not.toHaveBeenCalled();
  });

  it("hands deep write requests to the tool path", async () => {
    const { promise, inputs } = run([{ reply: "现在只能查阅。", reasoning: "想想" }, { reply: create }, { reply: "建好了" }], { deep: true });
    const result = await promise;
    expect(inputs.map((input) => input.mode)).toEqual(["deep", undefined, undefined]);
    expect(inputs[0]?.messages[0]?.content).toContain("<mcp_guide>");
    expect(result.content).toBe("建好了");

    const thread = detailToThread({
      id: "conv",
      title: "t",
      preview: "",
      updatedAt: 1,
      messages: [
        { id: "1", role: "user", content: inputs[0]!.messages[0]!.content },
        { id: "2", role: "assistant", content: "现在只能查阅。", reasoning: "想想" },
        { id: "3", role: "user", content: inputs[1]!.messages[0]!.content },
        { id: "4", role: "assistant", content: create },
        { id: "5", role: "user", content: inputs[2]!.messages[0]!.content },
        { id: "6", role: "assistant", content: "建好了" },
      ],
    });
    expect(thread.bubbles.map((bubble) => bubble.content)).toEqual(["新建一篇 Redis 文章", "建好了"]);
    expect(thread.bubbles[1]?.process?.items).toEqual(result.process.items);
  });

  it("keeps the deep answer when the handoff makes no call", async () => {
    const result = await run([{ reply: "原回答" }, { reply: "无需调用" }], { deep: true }).promise;
    expect(result.content).toBe("原回答");
    const thread = detailToThread({
      id: "conv",
      title: "t",
      preview: "无需调用",
      updatedAt: 1,
      messages: [
        { id: "1", role: "user", content: "问" },
        { id: "2", role: "assistant", content: "原回答" },
        { id: "3", role: "user", content: encodeHandoff() },
        { id: "4", role: "assistant", content: "无需调用" },
      ],
    });
    expect(thread.bubbles[1]?.content).toBe("原回答");
    expect(thread.preview).toBe("原回答");
  });

  it("uses native client tools when the server supports them", async () => {
    const { promise, inputs } = run([{ reply: "", toolCalls: [{ id: "k1", name: "create_article", arguments: { markdown: "# A" } }] }, { reply: "好了" }], {
      deep: true,
      mcp: bridge({ native: true }),
    });
    expect((await promise).content).toBe("好了");
    expect(inputs[0]?.clientTools?.map((tool) => tool.name)).not.toContain("search_articles");
    expect(inputs[0]?.messages[0]?.content).toBe("新建一篇 Redis 文章");
    expect(inputs[1]?.toolResults?.[0]).toMatchObject({ id: "k1", status: "done", pageId: "p1" });
  });

  it("executes MCP when the model emits DeepSeek DSML and strips stray DSML tags", async () => {
    const dsmlReply = [
      "我来新建这篇文章。",
      "<｜｜DSML｜｜ calls>",
      '<｜｜DSML｜｜ invoke name="create_article">',
      '<｜｜DSML｜｜ parameter name="title" string="true">Redis 入门</｜｜DSML｜｜ parameter>',
      '<｜｜DSML｜｜ parameter name="markdown" string="true">## 简介\n内存数据库</｜｜DSML｜｜ parameter>',
      "</｜｜DSML｜｜ invoke>",
      "</｜｜DSML｜｜ calls>",
    ].join("\n");
    const streamed: string[] = [];
    const { promise, mcp } = run(
      [
        (h) => {
          h.onDelta?.("我来新建这篇文章。\n<｜｜DSML");
          h.onDelta?.('｜｜ calls>\n<｜｜DSML｜｜ invoke name="create_article">...');
          return { reply: dsmlReply, raw: dsmlReply };
        },
        { reply: "已建好。\n</｜｜DSML｜｜ parameter>\n</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>" },
      ],
      { onUpdate: (snapshot) => streamed.push(snapshot.content) },
    );
    const result = await promise;
    expect(mcp.confirm).toHaveBeenCalledOnce();
    expect(mcp.call).toHaveBeenCalledWith(
      expect.objectContaining({ name: "create_article", args: { title: "Redis 入门", markdown: "## 简介\n内存数据库" } }),
      expect.any(AbortSignal),
    );
    expect(result.content).toBe("已建好。");
    expect(streamed.every((chunk) => !chunk.includes("DSML"))).toBe(true);

    const thread = detailToThread({
      id: "conv",
      title: "t",
      preview: "已建好。</｜｜DSML｜｜ calls>",
      updatedAt: 1,
      messages: [
        { id: "1", role: "user", content: "新建一篇 Redis 文章" },
        { id: "2", role: "assistant", content: dsmlReply },
      ],
    });
    expect(thread.bubbles[1]?.content).toBe("我来新建这篇文章。");
    expect(thread.preview).toBe("我来新建这篇文章。");
    expect(summaryToThread({ id: "conv", title: "t", preview: "已建好。</｜｜DSML｜｜ calls>", updatedAt: 1 }).preview).toBe("已建好。");
  });
});

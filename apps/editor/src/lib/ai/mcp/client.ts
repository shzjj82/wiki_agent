import { fetchAuthed, loadSession, refreshSession } from "@/store/remoteStore";

/** 知识库问答调用客户端自带的 wiki-agent MCP，走同源的 /mcp，和外部 AI 客户端用的是同一套工具。 */

export type McpTool = {
  name: string;
  description: string;
  inputSchema: {
    type?: string;
    properties?: Record<string, { type?: string; description?: string }>;
    required?: string[];
  };
  readOnly: boolean;
};

export type McpCall = { id: string; name: string; args: Record<string, unknown> };

export type McpResult = { ok: boolean; text: string; data?: Record<string, unknown> };

const ENDPOINT = "/mcp";
const PROTOCOL = "2025-06-18";
const TIMEOUT_MS = 90_000;
const AUTH_EXPIRED = /^(请先登录|Unauthorized|jwt expired|登录已过期.*|令牌.*过期.*)$/i;

let seq = 0;
let sessionId = "";
let cached: Promise<McpTool[]> | null = null;

type RpcReply = { result?: Record<string, unknown>; error?: { message?: string } };

function readReply(body: string, type: string): RpcReply {
  if (!type.includes("text/event-stream")) {
    return JSON.parse(body) as RpcReply;
  }
  for (const block of body.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (data) {
      const reply = JSON.parse(data) as RpcReply;
      if (reply.result || reply.error) {
        return reply;
      }
    }
  }
  throw new Error("MCP_EMPTY");
}

async function post(payload: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const session = loadSession();
  if (!session) {
    throw new Error("UNAUTHORIZED");
  }
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const controller = new AbortController();
  const abort = () => controller.abort();
  timeout.addEventListener("abort", abort);
  signal?.addEventListener("abort", abort);
  if (signal?.aborted) {
    abort();
  }
  try {
    return await fetchAuthed(session, (token) =>
      fetch(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": PROTOCOL,
          ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", ...payload }),
        signal: controller.signal,
      }),
    );
  } finally {
    timeout.removeEventListener("abort", abort);
    signal?.removeEventListener("abort", abort);
  }
}

async function rpc(method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  seq += 1;
  const response = await post({ id: seq, method, params }, signal);
  if (response.status === 401) {
    throw new Error("UNAUTHORIZED");
  }
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !/json|event-stream/.test(type)) {
    throw new Error("MCP_UNAVAILABLE");
  }
  sessionId = response.headers.get("mcp-session-id") || sessionId;
  const reply = readReply(await response.text(), type);
  if (reply.error) {
    throw new Error(reply.error.message || "MCP_FAILED");
  }
  return reply.result ?? {};
}

function readTool(value: unknown): McpTool | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const row = value as Record<string, unknown>;
  if (typeof row.name !== "string" || !row.name) {
    return null;
  }
  const annotations = (row.annotations ?? {}) as { readOnlyHint?: unknown };
  return {
    name: row.name,
    description: typeof row.description === "string" ? row.description : "",
    inputSchema: row.inputSchema && typeof row.inputSchema === "object" ? (row.inputSchema as McpTool["inputSchema"]) : {},
    readOnly: annotations.readOnlyHint === true,
  };
}

async function connect(): Promise<McpTool[]> {
  sessionId = "";
  await rpc("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "wiki-chat", version: "1.0.0" } });
  await post({ method: "notifications/initialized" }).catch(() => undefined);
  const listed = await rpc("tools/list", {});
  return (Array.isArray(listed.tools) ? listed.tools : []).map(readTool).filter((tool): tool is McpTool => Boolean(tool));
}

/** 工具清单对所有账号都一样，连上一次就记住。连不上时返回空列表，下次再试。 */
export function listMcpTools(): Promise<McpTool[]> {
  cached ??= connect().catch(() => {
    cached = null;
    return [];
  });
  return cached;
}

function toResult(result: Record<string, unknown>): McpResult {
  const text = (Array.isArray(result.content) ? result.content : [])
    .map((part) => (part && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : ""))
    .filter(Boolean)
    .join("\n");
  const data = result.structuredContent && typeof result.structuredContent === "object" ? (result.structuredContent as Record<string, unknown>) : undefined;
  return { ok: result.isError !== true, text, ...(data ? { data } : {}) };
}

export async function callMcpTool(call: McpCall, signal?: AbortSignal): Promise<McpResult> {
  const params = { name: call.name, arguments: call.args };
  try {
    const result = toResult(await rpc("tools/call", params, signal));
    // 令牌在服务端提前失效时，MCP 把它包成工具错误返回
    if (!result.ok && AUTH_EXPIRED.test(result.text.trim()) && loadSession()?.refreshToken) {
      if (await refreshSession()) {
        return toResult(await rpc("tools/call", params, signal));
      }
    }
    return result;
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    const aborted = err instanceof Error && err.name === "AbortError";
    return { ok: false, text: aborted ? "操作超时，请稍后再试" : "这次操作没有完成，请稍后再试" };
  }
}

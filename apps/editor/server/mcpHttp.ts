import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import { cliLaunchCommand, cliRuntimeDir } from "../scripts/lib/cli-install.mjs";
import { createMcpHandler } from "../scripts/lib/wiki-mcp.mjs";

const MCP_PATH = "/mcp";
const STDIO_CONFIG_PATH = "/mcp/stdio-config";

function pathnameOf(req: IncomingMessage): string {
  return new URL(req.url ?? "/", "http://127.0.0.1").pathname;
}

function isLoopbackHost(hostHeader: string | undefined): boolean {
  const raw = String(hostHeader ?? "")
    .trim()
    .toLowerCase();
  if (!raw) return false;
  if (raw.startsWith("[")) {
    const end = raw.indexOf("]");
    return (end > 0 ? raw.slice(1, end) : raw) === "::1";
  }
  const name = raw.split(":")[0];
  return name === "localhost" || name === "127.0.0.1" || name === "::1";
}

function cors(res: ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  cors(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function bearerToken(req: IncomingMessage): string {
  const header = String(req.headers.authorization ?? "").trim();
  const matched = header.match(/^Bearer\s+(.+)$/i);
  return matched?.[1]?.trim() ?? "";
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function stdioLaunch() {
  const bundledCli = path.join(cliRuntimeDir(), "wiki-cli.mjs");
  if (fs.existsSync(bundledCli)) {
    const launch = cliLaunchCommand({ entry: bundledCli, bundled: true });
    return { command: launch.command, args: [...launch.args, "mcp"] };
  }
  const repoCli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../scripts/wiki.mjs");
  const launch = cliLaunchCommand({ entry: repoCli, bundled: false });
  return { command: launch.command, args: [...launch.args, "mcp"] };
}

async function handleRpc(req: IncomingMessage, res: ServerResponse, gatewayBase: string): Promise<void> {
  const token = bearerToken(req);
  if (!token) {
    sendJson(res, 401, { success: false, message: "请先登录 wiki-agent，再把访问令牌填进 MCP 客户端" });
    return;
  }
  let payload: unknown;
  try {
    payload = JSON.parse((await readBody(req)) || "null");
  } catch {
    sendJson(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "无法解析 JSON" } });
    return;
  }
  const handle = createMcpHandler({
    gateway: gatewayBase,
    session: { token, baseUrl: gatewayBase, expiresAt: 0 },
  });
  const sessionId = String(req.headers["mcp-session-id"] ?? "").trim() || crypto.randomUUID();
  cors(res);
  res.setHeader("Mcp-Session-Id", sessionId);
  if (Array.isArray(payload)) {
    const replies = (await Promise.all(payload.map((item) => handle(item)))).filter(Boolean);
    sendJson(res, 200, replies);
    return;
  }
  const reply = await handle(payload);
  if (!reply) {
    res.statusCode = 202;
    res.end();
    return;
  }
  sendJson(res, 200, reply);
}

/** 处理远程 MCP。命中 /mcp 时返回 true。 */
export async function handleMcpHttp(req: IncomingMessage, res: ServerResponse, gatewayBase: string): Promise<boolean> {
  const pathname = pathnameOf(req);
  if (pathname !== MCP_PATH && pathname !== STDIO_CONFIG_PATH) {
    return false;
  }
  if (req.method === "OPTIONS") {
    cors(res);
    res.statusCode = 204;
    res.end();
    return true;
  }
  if (pathname === STDIO_CONFIG_PATH) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendJson(res, 405, { success: false, message: "只支持 GET" });
      return true;
    }
    if (!isLoopbackHost(req.headers.host)) {
      sendJson(res, 404, { success: false, message: "Not found" });
      return true;
    }
    sendJson(res, 200, { success: true, data: stdioLaunch() });
    return true;
  }
  if (req.method === "DELETE") {
    cors(res);
    res.statusCode = 200;
    res.end();
    return true;
  }
  if (req.method === "GET") {
    if (!bearerToken(req)) {
      sendJson(res, 401, { success: false, message: "请先登录 wiki-agent，再把访问令牌填进 MCP 客户端" });
      return true;
    }
    cors(res);
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.write(": connected\n\n");
    return true;
  }
  if (req.method !== "POST") {
    cors(res);
    res.statusCode = 405;
    res.setHeader("Allow", "GET, POST, DELETE, OPTIONS");
    res.end();
    return true;
  }
  await handleRpc(req, res, gatewayBase);
  return true;
}

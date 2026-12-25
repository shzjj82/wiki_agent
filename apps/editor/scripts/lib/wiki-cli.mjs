/**
 * wiki 命令行共用逻辑：会话、网关请求、SSE、Markdown ↔ 文档。
 * 给 apps/editor/scripts/wiki.mjs 和测试用，不依赖浏览器 localStorage。
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_GATEWAY, stripSlash } from "./gateway.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "../../../..");

export const WIKI_APP_CODE = "wiki";
export const EXPIRY_SKEW_MS = 60_000;
export const JSON_TIMEOUT_MS = 20_000;
export const STREAM_TIMEOUT_MS = 5 * 60_000;

export const WRITE_SYSTEM =
  "你是 wiki-agent 的写作助手。按用户要求写出可以直接放进知识库的 Markdown 正文。用 Markdown 标题和段落。不要输出 Editor.js JSON。不要寒暄。用户要求改写某篇文章时，只输出改写后的完整正文。";

export const ASK_SYSTEM =
  "你是 wiki 知识库问答助手。没有上传文件时，不要说「根据你上传的文件」。待办、日期、负责人和文档标题不要编造。是否只根据知识库回答，由服务端按检索分数追加说明。";

export const CLI_NAME = "wiki-agent";

export const COMMANDS = new Set([
  "help",
  "install",
  "login",
  "logout",
  "whoami",
  "status",
  "ls",
  "read",
  "write",
  "ask",
  "chat",
]);

/* ------------------------------------------------------------------ env */

function parseEnvFile(text) {
  const out = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/** 进程环境优先；只有未设置时才用仓库根 .env 兜底 */
export function loadRepoEnv(root = REPO_ROOT, files = [".env", ".env.local"]) {
  for (const name of files) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    for (const [key, value] of Object.entries(parseEnvFile(fs.readFileSync(file, "utf8")))) {
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}

export function wikiHome(env = process.env) {
  const custom = String(env.WIKI_HOME || "").trim();
  if (custom) return path.resolve(custom);
  return path.join(os.homedir(), ".wiki-agent");
}

export function sessionPath(env = process.env) {
  return path.join(wikiHome(env), "session.json");
}

export function resolveGateway({ flag = "", sessionBase = "", env = process.env } = {}) {
  const candidates = [flag, env.WIKI_GATEWAY, sessionBase, env.GATEWAY_BASE_URL, env.DESKTOP_GATEWAY_BASE, DEFAULT_GATEWAY];
  for (const item of candidates) {
    const url = stripSlash(item);
    if (url) return url;
  }
  return DEFAULT_GATEWAY;
}

/* ----------------------------------------------------------------- args */

function takeValue(argv, i, name) {
  const value = argv[i + 1];
  if (value === undefined || value.startsWith("-")) {
    throw new Error(`缺少 ${name} 的值`);
  }
  return value;
}

export function parseCli(argv) {
  const flags = {
    help: false,
    username: "",
    password: "",
    gateway: "",
    page: "",
    save: false,
    out: "",
    title: "",
    json: false,
    rag: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (a === "-h" || a === "--help") flags.help = true;
    else if (a === "--save") flags.save = true;
    else if (a === "--json") flags.json = true;
    else if (a === "--rag") flags.rag = true;
    else if (a === "-u" || a === "--username") {
      flags.username = takeValue(argv, i, a);
      i += 1;
    } else if (a.startsWith("--username=")) flags.username = a.slice("--username=".length);
    else if (a === "--password") {
      flags.password = takeValue(argv, i, a);
      i += 1;
    } else if (a.startsWith("--password=")) flags.password = a.slice("--password=".length);
    else if (a === "--gateway") {
      flags.gateway = takeValue(argv, i, a);
      i += 1;
    } else if (a.startsWith("--gateway=")) flags.gateway = a.slice("--gateway=".length);
    else if (a === "--page") {
      flags.page = takeValue(argv, i, a);
      i += 1;
    } else if (a.startsWith("--page=")) flags.page = a.slice("--page=".length);
    else if (a === "--out") {
      flags.out = takeValue(argv, i, a);
      i += 1;
    } else if (a.startsWith("--out=")) flags.out = a.slice("--out=".length);
    else if (a === "--title") {
      flags.title = takeValue(argv, i, a);
      i += 1;
    } else if (a.startsWith("--title=")) flags.title = a.slice("--title=".length);
    else if (a.startsWith("-")) throw new Error(`未知参数 ${a}`);
    else positional.push(a);
  }
  return { flags, positional };
}

/* -------------------------------------------------------------- session */

export function emptySession() {
  return {
    baseUrl: "",
    token: "",
    username: "",
    accountId: "",
    refreshToken: "",
    expiresAt: 0,
  };
}

export function normalizeSession(raw) {
  if (!raw || typeof raw !== "object") return null;
  const token = String(raw.token || "").trim();
  const refreshToken = String(raw.refreshToken || "").trim();
  if (!token && !refreshToken) return null;
  const expiresAt = Number(raw.expiresAt);
  return {
    baseUrl: stripSlash(raw.baseUrl),
    token,
    username: String(raw.username || "").trim(),
    accountId: String(raw.accountId || "").trim(),
    refreshToken,
    expiresAt: Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : 0,
  };
}

export function loadSession(file = sessionPath()) {
  try {
    const raw = fs.readFileSync(file, "utf8");
    return normalizeSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveSession(session, file = sessionPath()) {
  const next = normalizeSession(session);
  if (!next) {
    clearSession(file);
    return;
  }
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // Windows 没有 POSIX 权限位
  }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // ignore
  }
}

export function clearSession(file = sessionPath()) {
  try {
    fs.unlinkSync(file);
  } catch (err) {
    if (!err || err.code !== "ENOENT") throw err;
  }
}

export function accessStillValid(session, now = Date.now()) {
  if (!session?.token) return false;
  if (!session.expiresAt) return true;
  return session.expiresAt - EXPIRY_SKEW_MS > now;
}

export function sessionFromAuth(data, fallbackUsername, previous = {}) {
  const token = String(data?.token || "").trim();
  if (!token) throw new Error("登录失败");
  const expiresIn = Number(data?.expiresIn);
  const accountId = String(data?.user?.accountId || previous.accountId || "").trim();
  return {
    baseUrl: stripSlash(previous.baseUrl),
    token,
    username: String(data?.user?.username || fallbackUsername || previous.username || "").trim(),
    accountId,
    refreshToken: String(data?.refreshToken || previous.refreshToken || "").trim(),
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : 0,
  };
}

/* ----------------------------------------------------------------- http */

export function wikiHeaders(extra = {}) {
  return {
    Accept: "application/json",
    "X-App-Code": WIKI_APP_CODE,
    ...extra,
  };
}

export function gatewayUrl(baseUrl, pathname) {
  const pathPart = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${stripSlash(baseUrl)}${pathPart}`;
}

function timeoutSignal(ms, extra) {
  const timeout = AbortSignal.timeout(ms);
  if (!extra) return timeout;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([timeout, extra]);
  const controller = new AbortController();
  const abort = (reason) => {
    if (!controller.signal.aborted) controller.abort(reason);
  };
  timeout.addEventListener("abort", () => abort(timeout.reason), { once: true });
  extra.addEventListener("abort", () => abort(extra.reason), { once: true });
  return controller.signal;
}

export async function readJson(response) {
  const text = await response.text().catch(() => "");
  if (!text) return { text, json: null };
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    return { text, json: null };
  }
}

export function envelopeError(response, json, fallback) {
  const message = String(json?.message || "").trim();
  if (message && message !== "UNAUTHORIZED") return message;
  if (response.status === 401 || message === "UNAUTHORIZED") return fallback || "请先登录";
  const code = String(json?.code ?? "").trim();
  if (code && code !== String(response.status)) return code;
  return fallback || `请求失败（${response.status}）`;
}

export async function wikiFetch(baseUrl, pathname, init = {}, { timeout = JSON_TIMEOUT_MS, signal } = {}) {
  const headers = wikiHeaders(init.headers || {});
  try {
    return await fetch(gatewayUrl(baseUrl, pathname), {
      ...init,
      headers,
      signal: timeoutSignal(timeout, signal || init.signal),
    });
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new Error(signal?.aborted ? "已取消" : "请求超时");
    }
    throw new Error("连不上网关");
  }
}

export async function loginRemote({ baseUrl, username, password }) {
  const response = await wikiFetch(baseUrl, "/wiki/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const { json } = await readJson(response);
  if (!response.ok || !json?.success || !json?.data?.token) {
    throw new Error(envelopeError(response, json, "登录失败"));
  }
  return sessionFromAuth(json.data, username, { baseUrl });
}

export async function refreshRemote(session) {
  if (!session?.refreshToken) return null;
  const response = await wikiFetch(session.baseUrl, "/wiki/auth/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken: session.refreshToken }),
  });
  const { json } = await readJson(response);
  if (!response.ok || !json?.success || !json?.data?.token) return null;
  return sessionFromAuth(json.data, session.username, session);
}

export async function logoutRemote(session) {
  if (!session?.token && !session?.refreshToken) return;
  try {
    await wikiFetch(session.baseUrl, "/wiki/auth/logout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: JSON.stringify(session.refreshToken ? { refreshToken: session.refreshToken } : {}),
    });
  } catch {
    // 本地会话总会清掉
  }
}

export async function prepareSession(session, persist = saveSession) {
  if (!session) return null;
  if (accessStillValid(session)) return session;
  const next = await refreshRemote(session);
  if (!next) return null;
  persist(next);
  return next;
}

export async function wikiRequest(session, method, pathname, body, { retried = false, persist = saveSession } = {}) {
  const ready = await prepareSession(session, persist);
  if (!ready?.token) throw new Error("请先登录");
  const response = await wikiFetch(ready.baseUrl, pathname, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ready.token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401 && !retried && ready.refreshToken) {
    ready.expiresAt = 0;
    const next = await refreshRemote(ready);
    if (next) {
      persist(next);
      Object.assign(session, next);
      return wikiRequest(session, method, pathname, body, { retried: true, persist });
    }
  }
  const { json } = await readJson(response);
  if (!json?.success) throw new Error(envelopeError(response, json));
  Object.assign(session, ready);
  return json.data;
}

export async function listDocuments(session) {
  const data = await wikiRequest(session, "GET", "/wiki/documents?scope=mine&tree=1");
  const rows = data?.posts ?? data?.documents ?? [];
  return rows
    .map((raw) => {
      if (!raw || typeof raw !== "object") return null;
      const code = raw.appCode ?? raw.app_code;
      if (typeof code === "string" && code !== WIKI_APP_CODE) return null;
      const id = typeof raw.id === "string" ? raw.id : "";
      if (!id) return null;
      return {
        id,
        title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : "未命名",
        parentId: typeof raw.parentId === "string" ? raw.parentId : null,
        updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
      };
    })
    .filter(Boolean);
}

export async function loadDocument(session, id) {
  const data = await wikiRequest(session, "GET", `/wiki/documents/id/${encodeURIComponent(id)}`);
  const raw = data?.post ?? data?.document ?? data;
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string") {
    throw new Error("找不到这篇文章");
  }
  const body = raw.body && typeof raw.body === "object" && Array.isArray(raw.body.blocks) ? raw.body : { blocks: [] };
  return {
    id: raw.id,
    title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : "未命名",
    parentId: typeof raw.parentId === "string" ? raw.parentId : null,
    body,
  };
}

export async function createDocument(session, { title, body, parentId = null }) {
  const data = await wikiRequest(session, "POST", "/wiki/documents", {
    title: title || "未命名",
    type: "life",
    kind: "article",
    parentId,
    summary: "",
    coverUrl: "",
    props: {},
    body,
    visibility: "private",
  });
  const raw = data?.post ?? data?.document;
  const id = raw && typeof raw.id === "string" ? raw.id : "";
  if (!id) throw new Error("新建文章失败");
  return { id, title: typeof raw.title === "string" ? raw.title : title };
}

export async function saveDocument(session, page) {
  const data = await wikiRequest(session, "PUT", `/wiki/documents/${encodeURIComponent(page.id)}`, {
    title: page.title || "未命名",
    type: "life",
    kind: "article",
    parentId: page.parentId ?? null,
    summary: "",
    coverUrl: "",
    props: {},
    body: page.body,
    visibility: "private",
  });
  const raw = data?.post ?? data?.document;
  return {
    id: page.id,
    title: typeof raw?.title === "string" && raw.title.trim() ? raw.title.trim() : page.title,
  };
}

export async function chatStatus(session) {
  const ready = await prepareSession(session);
  if (!ready?.token) return { enabled: false, reason: "请先登录" };
  Object.assign(session, ready);
  let response;
  try {
    response = await wikiFetch(ready.baseUrl, "/wiki/agents/chat/status", {
      method: "GET",
      headers: { Authorization: `Bearer ${ready.token}` },
    });
  } catch {
    return { enabled: false, reason: "连不上网关" };
  }
  const { json } = await readJson(response);
  if (response.status === 401) return { enabled: false, reason: "请先登录" };
  if (!response.ok || !json?.success) {
    return { enabled: false, reason: envelopeError(response, json, "写作服务不可用") };
  }
  const enabled = Boolean(json.data?.enabled);
  return {
    enabled,
    model: json.data?.model ?? null,
    reason: enabled ? undefined : "写作服务未开通",
  };
}

/* ------------------------------------------------------------------ sse */

export function createSseState() {
  return { buf: "", reply: "", conversationId: "", sources: [], done: false, error: "" };
}

export function consumeSseText(state, chunk) {
  state.buf += chunk;
  const parts = state.buf.split("\n\n");
  state.buf = parts.pop() ?? "";
  const deltas = [];
  for (const block of parts) {
    const data = block
      .split("\n")
      .filter((item) => item.startsWith("data:"))
      .map((item) => item.slice(5).trimStart())
      .join("\n")
      .trim();
    if (!data) continue;
    if (data === "[DONE]") {
      state.done = true;
      continue;
    }
    let ev;
    try {
      ev = JSON.parse(data);
    } catch {
      continue;
    }
    if (ev.error) {
      state.error = String(ev.error);
      continue;
    }
    if (typeof ev.delta === "string" && ev.delta) {
      state.reply += ev.delta;
      deltas.push(ev.delta);
    }
    if (typeof ev.reply === "string" && ev.reply) {
      state.reply = ev.reply;
    }
    if (typeof ev.conversationId === "string" && ev.conversationId.trim()) {
      state.conversationId = ev.conversationId.trim();
    }
    if (Array.isArray(ev.sources) && ev.sources.length) {
      state.sources = ev.sources;
    }
  }
  return deltas;
}

export async function streamChat(session, { messages, system, rag, conversationId, signal, onDelta }) {
  const ready = await prepareSession(session);
  if (!ready?.token) throw new Error("请先登录");
  Object.assign(session, ready);
  const response = await wikiFetch(
    ready.baseUrl,
    "/wiki/agents/chat",
    {
      method: "POST",
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        Authorization: `Bearer ${ready.token}`,
      },
      body: JSON.stringify({
        sync: false,
        messages,
        ...(system ? { system } : {}),
        ...(conversationId ? { conversationId } : {}),
        ...(rag ? { rag: true } : {}),
      }),
    },
    { timeout: STREAM_TIMEOUT_MS, signal },
  );

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream")) {
    const { json } = await readJson(response);
    if (!response.ok || !json?.success) throw new Error(envelopeError(response, json, "写作失败"));
    const reply = String(json.data?.reply ?? "").trim();
    if (!reply) throw new Error("没有生成内容");
    onDelta?.(reply);
    return {
      reply,
      conversationId: typeof json.data?.conversationId === "string" ? json.data.conversationId : conversationId || "",
      sources: Array.isArray(json.data?.sources) ? json.data.sources : [],
    };
  }

  if (!response.ok) {
    const { json } = await readJson(response);
    throw new Error(envelopeError(response, json, "写作失败"));
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("连不上网关");
  const dec = new TextDecoder();
  const state = createSseState();
  state.conversationId = conversationId || "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const deltas = consumeSseText(state, dec.decode(value, { stream: true }));
    if (state.error) throw new Error(state.error);
    for (const delta of deltas) onDelta?.(delta);
    if (state.done) break;
  }
  if (state.buf.trim()) {
    const deltas = consumeSseText(state, "\n\n");
    if (state.error) throw new Error(state.error);
    for (const delta of deltas) onDelta?.(delta);
  }
  const reply = state.reply.trim();
  if (!reply) throw new Error("没有生成内容");
  return { reply, conversationId: state.conversationId, sources: state.sources };
}

/* -------------------------------------------------------------- markdown */

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInline(text) {
  let out = escapeHtml(text);
  out = out.replace(/`([^`\n]+)`/g, '<code class="md-inline-code">$1</code>');
  const links = [];
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_all, label, href) => {
    links.push(`<a href="${href}" target="_blank" rel="noopener">${label}</a>`);
    return `\u0000${links.length - 1}\u0000`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  return out.replace(/\u0000(\d+)\u0000/g, (_all, index) => links[Number(index)] ?? "");
}

function stripHtml(text) {
  return String(text || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .trim();
}

export function markdownToDocument(source) {
  const lines = String(source || "").replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = line.match(/^\s*```(\S*)\s*$/);
    if (fence) {
      const code = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i] ?? "")) {
        code.push(lines[i] ?? "");
        i += 1;
      }
      if (i < lines.length) i += 1;
      const text = code.join("\n");
      if (text.trim()) {
        blocks.push({ type: "code", data: { code: text, language: fence[1] || "" } });
      }
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const text = renderInline(heading[2] || "").trim();
      if (text) blocks.push({ type: "header", data: { text, level: heading[1].length } });
      i += 1;
      continue;
    }
    if (/^\s*---+\s*$/.test(line)) {
      blocks.push({ type: "delimiter", data: {} });
      i += 1;
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? "")) {
        quote.push((lines[i] ?? "").replace(/^\s*>\s?/, ""));
        i += 1;
      }
      const text = quote.map((item) => renderInline(item).trim()).filter(Boolean).join("<br>");
      if (text) blocks.push({ type: "quote", data: { text, caption: "", alignment: "left" } });
      continue;
    }
    const listMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[2]);
      const items = [];
      while (i < lines.length) {
        const next = (lines[i] ?? "").match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (!next) break;
        items.push({ content: renderInline(next[3] || "").trim(), meta: {}, items: [] });
        i += 1;
      }
      if (items.length) {
        blocks.push({ type: "list", data: { style: ordered ? "ordered" : "unordered", meta: {}, items } });
      }
      continue;
    }
    const para = [line];
    i += 1;
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() &&
      !/^\s*```/.test(lines[i] ?? "") &&
      !/^(#{1,6})\s+/.test(lines[i] ?? "") &&
      !/^\s*>\s?/.test(lines[i] ?? "") &&
      !/^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i] ?? "") &&
      !/^\s*---+\s*$/.test(lines[i] ?? "")
    ) {
      para.push(lines[i] ?? "");
      i += 1;
    }
    const text = renderInline(para.join("\n")).replace(/\n/g, "<br>").trim();
    if (text) blocks.push({ type: "paragraph", data: { text } });
  }
  return {
    time: Date.now(),
    version: "2.30.7",
    blocks: blocks.length ? blocks : [{ type: "header", data: { text: "", level: 1 } }],
  };
}

export function titleFromMarkdown(source, fallback = "未命名") {
  for (const block of markdownToDocument(source).blocks) {
    if (block.type !== "header") continue;
    const text = stripHtml(block.data?.text);
    if (text) return text;
  }
  const first = String(source || "")
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);
  return first ? first.replace(/^#+\s*/, "").slice(0, 80) : fallback;
}

function previewList(items, ordered, depth) {
  const lines = [];
  items.forEach((item, index) => {
    const row = item && typeof item === "object" ? item : { content: String(item ?? "") };
    const text = stripHtml(row.content ?? row.text ?? "");
    const mark = ordered ? `${index + 1}.` : "-";
    if (text) lines.push(`${"  ".repeat(depth)}${mark} ${text}`);
    const children = Array.isArray(row.items) ? row.items : [];
    if (children.length) lines.push(...previewList(children, ordered, depth + 1));
  });
  return lines;
}

export function documentToMarkdown(body) {
  const blocks = Array.isArray(body?.blocks) ? body.blocks : [];
  const parts = [];
  for (const block of blocks) {
    const data = block?.data ?? {};
    if (block?.type === "header") {
      const level = Math.min(6, Math.max(1, Number(data.level) || 2));
      const text = stripHtml(data.text);
      if (text) parts.push(`${"#".repeat(level)} ${text}`);
      continue;
    }
    if (block?.type === "paragraph") {
      const text = stripHtml(data.text);
      if (text) parts.push(text);
      continue;
    }
    if (block?.type === "list") {
      const items = Array.isArray(data.items) ? data.items : [];
      const lines = previewList(items, data.style === "ordered", 0);
      if (lines.length) parts.push(lines.join("\n"));
      continue;
    }
    if (block?.type === "quote") {
      const text = stripHtml(data.text);
      if (text) parts.push(text.split("\n").map((line) => `> ${line}`).join("\n"));
      continue;
    }
    if (block?.type === "code") {
      const code = String(data.code ?? "").replace(/\n$/, "");
      if (code.trim()) parts.push(`\`\`\`${data.language || ""}\n${code}\n\`\`\``);
      continue;
    }
    if (block?.type === "delimiter") {
      parts.push("---");
    }
  }
  return parts.join("\n\n").trim();
}

export function withPageContext(prompt, page) {
  if (!page) return prompt;
  const markdown = documentToMarkdown(page.body);
  const clipped = markdown.length > 6000 ? `${markdown.slice(0, 6000)}\n…` : markdown;
  return `${prompt}\n\n——\n当前文章《${page.title}》正文：\n${clipped || "（正文为空）"}`;
}

export function printTree(nodes) {
  const byParent = new Map();
  for (const node of nodes) {
    const key = node.parentId || "";
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(node);
  }
  const lines = [];
  const walk = (parentId, depth) => {
    for (const node of byParent.get(parentId) || []) {
      lines.push(`${"  ".repeat(depth)}${node.title}  ${node.id}`);
      walk(node.id, depth + 1);
    }
  };
  walk("", 0);
  const seen = new Set(lines.map((line) => line.trim().split(/\s+/).at(-1)));
  for (const node of nodes) {
    if (!seen.has(node.id) && node.parentId && !nodes.some((item) => item.id === node.parentId)) {
      lines.push(`${node.title}  ${node.id}`);
    }
  }
  return lines;
}

/* --------------------------------------------------------------- install */

export function cliEntryPath() {
  return path.join(REPO_ROOT, "apps/editor/scripts/wiki.mjs");
}

export function defaultCliBinDir(env = process.env, platform = process.platform) {
  const custom = String(env.WIKI_CLI_BIN || "").trim();
  if (custom) return path.resolve(custom);
  const home = env.HOME || env.USERPROFILE || os.homedir();
  return path.join(home, ".local", "bin");
}

export function pathHasDir(dir, env = process.env, platform = process.platform) {
  const target = path.resolve(dir);
  const parts = String(env.PATH || env.Path || "")
    .split(platform === "win32" ? ";" : ":")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => path.resolve(item));
  return parts.includes(target);
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function launcherSource(entry = cliEntryPath(), platform = process.platform) {
  if (platform === "win32") {
    return `@echo off\r\nnode "${entry}" %*\r\n`;
  }
  return `#!/bin/sh\nexec node ${shellQuote(entry)} "$@"\n`;
}

export function installCli({
  binDir = defaultCliBinDir(),
  entry = cliEntryPath(),
  platform = process.platform,
} = {}) {
  fs.mkdirSync(binDir, { recursive: true });
  const launcher = path.join(binDir, platform === "win32" ? `${CLI_NAME}.cmd` : CLI_NAME);
  fs.writeFileSync(launcher, launcherSource(entry, platform), { encoding: "utf8", mode: 0o755 });
  if (platform !== "win32") fs.chmodSync(launcher, 0o755);
  return {
    name: CLI_NAME,
    binDir,
    launcher,
    onPath: pathHasDir(binDir, process.env, platform),
  };
}

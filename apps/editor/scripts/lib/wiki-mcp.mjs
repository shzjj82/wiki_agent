/**
 * wiki-agent 的 MCP 服务。stdio 和 HTTP 共用同一套工具，AI 客户端用 Markdown 读写文章。
 */

import readline from "node:readline";
import { childPages, createArticle, syncSubpages, updateArticle } from "./wiki-article.mjs";
import {
  listDocuments,
  loadDocument,
  loadSession,
  loginRemote,
  prepareSession,
  resolveGateway,
  saveSession,
} from "./wiki-cli.mjs";
import { documentToMarkdown, lossyBlocks, withChildLinks } from "./wiki-markdown.mjs";
import { searchArticles } from "./wiki-search.mjs";

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const text = (description) => ({ type: "string", description });
const ID = text("文章 id，可用 list_articles 或 search_articles 查到");
const MARKDOWN = text("Markdown 正文。支持标题、列表、表格、引用、代码块、图片和 <details> 折叠块。单独一行的 [标题](wiki:文章id) 会保存为子页面链接");

const TOOLS = [
  {
    name: "create_article",
    description: "把 Markdown 保存成一篇新的 wiki-agent 文章，返回文章 id。",
    inputSchema: {
      type: "object",
      properties: {
        markdown: MARKDOWN,
        title: text("文章标题。不填时使用 Markdown 里的第一个标题"),
        parent_id: text("放到这篇文章下面，作为子页面。新建后会在父页正文加上子页面链接"),
      },
      required: ["markdown"],
    },
  },
  {
    name: "append_article",
    description: "把 Markdown 追加到已有文章末尾，原有内容保持不变。",
    inputSchema: { type: "object", properties: { id: ID, markdown: MARKDOWN }, required: ["id", "markdown"] },
  },
  {
    name: "update_article",
    description: "用 Markdown 替换已有文章的全部内容。正文里的子页面链接会保留，缺少的会自动补到末尾。只想补充内容时请用 append_article。",
    inputSchema: {
      type: "object",
      properties: {
        id: ID,
        markdown: MARKDOWN,
        title: text("新的文章标题"),
        force: { type: "boolean", description: "文章含有附件、待办等 Markdown 无法保留的内容时，仍然覆盖" },
      },
      required: ["id", "markdown"],
    },
  },
  {
    name: "sync_subpages",
    description: "把这篇文章的子页面补进正文。目录里有子页面、正文里却看不到时使用。",
    inputSchema: { type: "object", properties: { id: ID }, required: ["id"] },
  },
  {
    name: "read_article",
    description: "以 Markdown 读取一篇文章，并返回父页面和直接子页面。",
    inputSchema: { type: "object", properties: { id: ID }, required: ["id"] },
    annotations: { readOnlyHint: true },
  },
  {
    name: "search_articles",
    description: "按标题和正文检索已有文章，返回命中片段。回答知识库问题、查找某段内容时先用这个，再用 read_article 读全文。",
    inputSchema: {
      type: "object",
      properties: {
        query: text("要查找的关键词或问题"),
        limit: { type: "integer", minimum: 1, maximum: 50, description: "最多返回多少篇，默认 8" },
      },
      required: ["query"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "list_articles",
    description: "列出当前账号的文章，可按标题筛选，也可只列某一页的直接子页面。按正文查找请用 search_articles。",
    inputSchema: {
      type: "object",
      properties: {
        query: text("标题关键词"),
        parent_id: text("只列出这篇文章下面的直接子页面"),
        limit: { type: "integer", minimum: 1, maximum: 500, description: "最多返回多少篇，默认 100" },
      },
    },
    annotations: { readOnlyHint: true },
  },
];

function arg(args, key, required = true) {
  const value = args?.[key];
  if (value === undefined || value === null || value === "") {
    if (required) throw new Error(`缺少参数 ${key}`);
    return "";
  }
  if (typeof value !== "string") throw new Error(`参数 ${key} 必须是字符串`);
  return value;
}

export function createMcpHandler({ gateway = "", env = process.env, version = "1.0.0", session: injected = null } = {}) {
  let pending = null;
  const bodies = new Map();
  const noPersist = () => {};

  async function loadSearchDocs(session) {
    const rows = await listDocuments(session);
    const stale = rows.filter((row) => bodies.get(row.id)?.updatedAt !== row.updatedAt);
    let cursor = 0;
    const worker = async () => {
      while (cursor < stale.length) {
        const row = stale[cursor++];
        try {
          const page = await loadDocument(session, row.id);
          bodies.set(row.id, {
            id: page.id,
            title: page.title,
            parentId: page.parentId,
            markdown: documentToMarkdown(page.body),
            updatedAt: page.updatedAt || row.updatedAt,
          });
        } catch {
          bodies.set(row.id, { id: row.id, title: row.title, parentId: row.parentId, markdown: "", updatedAt: row.updatedAt });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, stale.length) }, worker));
    const live = new Set(rows.map((row) => row.id));
    for (const id of bodies.keys()) {
      if (!live.has(id)) bodies.delete(id);
    }
    return rows.map((row) => bodies.get(row.id)).filter(Boolean);
  }

  async function remember(session, id) {
    try {
      const page = await loadDocument(session, id);
      bodies.set(page.id, {
        id: page.id,
        title: page.title,
        parentId: page.parentId,
        markdown: documentToMarkdown(page.body),
        updatedAt: page.updatedAt,
      });
    } catch {
      bodies.delete(id);
    }
  }

  async function loadReady() {
    if (injected?.token) {
      return {
        ...injected,
        persist: noPersist,
        baseUrl: resolveGateway({ flag: gateway, sessionBase: injected.baseUrl, env }),
      };
    }
    let session = loadSession();
    if (session) {
      session.baseUrl = resolveGateway({ flag: gateway, sessionBase: session.baseUrl, env });
      session = await prepareSession(session, saveSession);
    }
    if (!session?.token && env.WIKI_USERNAME && env.WIKI_PASSWORD) {
      session = await loginRemote({
        baseUrl: resolveGateway({ flag: gateway, env }),
        username: env.WIKI_USERNAME,
        password: env.WIKI_PASSWORD,
      });
      saveSession(session);
    }
    if (!session?.token) throw new Error("wiki-agent 还没有登录，请先在终端运行 wiki-agent login");
    return session;
  }

  // 并发调用共用同一次刷新，避免刷新令牌被重复使用
  function session() {
    pending ??= loadReady().finally(() => {
      pending = null;
    });
    return pending.then((ready) => ({ ...ready }));
  }

  async function call(name, args) {
    const tool = TOOLS.find((item) => item.name === name);
    if (!tool) throw new Error(`未知工具 ${name}`);
    for (const key of tool.inputSchema.required ?? []) arg(args, key);
    const ready = await session();
    if (name === "create_article") {
      const created = await createArticle(ready, {
        markdown: arg(args, "markdown"),
        title: arg(args, "title", false).trim(),
        parentId: arg(args, "parent_id", false).trim() || null,
      });
      await remember(ready, created.id);
      if (created.parentId) bodies.delete(created.parentId);
      return created;
    }
    if (name === "sync_subpages") {
      const synced = await syncSubpages(ready, arg(args, "id").trim());
      await remember(ready, synced.id);
      return synced;
    }
    if (name === "append_article") {
      const page = await loadDocument(ready, arg(args, "id").trim());
      const saved = await updateArticle(ready, page, { markdown: arg(args, "markdown"), append: true });
      await remember(ready, page.id);
      return saved;
    }
    if (name === "update_article") {
      const page = await loadDocument(ready, arg(args, "id").trim());
      const lossy = lossyBlocks(page.body);
      if (lossy.length && args.force !== true) {
        throw new Error(`这篇文章含有 Markdown 无法保留的内容（${lossy.join("、")}）。请改用 append_article，或设置 force 为 true 覆盖`);
      }
      const saved = await updateArticle(ready, page, { markdown: arg(args, "markdown"), title: arg(args, "title", false).trim() });
      await remember(ready, page.id);
      return saved;
    }
    if (name === "read_article") {
      const page = await loadDocument(ready, arg(args, "id").trim());
      const children = await childPages(ready, page.id);
      const body = withChildLinks(page.body, children);
      return { id: page.id, title: page.title, parentId: page.parentId, children, markdown: documentToMarkdown(body) };
    }
    if (name === "search_articles") {
      const query = arg(args, "query").trim();
      if (!query) throw new Error("缺少参数 query");
      const limit = Math.min(50, Math.max(1, Number(args?.limit) || 8));
      const hits = searchArticles(await loadSearchDocs(ready), query, limit);
      return { query, total: hits.length, articles: hits };
    }
    const query = arg(args, "query", false).trim().toLowerCase();
    const parentId = arg(args, "parent_id", false).trim();
    const limit = Math.min(500, Math.max(1, Number(args?.limit) || 100));
    const rows = (await listDocuments(ready)).filter((row) => {
      if (parentId && row.parentId !== parentId) return false;
      return !query || row.title.toLowerCase().includes(query);
    });
    return { total: rows.length, articles: rows.slice(0, limit) };
  }

  async function dispatch(method, params) {
    if (method === "initialize") {
      const asked = params?.protocolVersion;
      return {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "wiki-agent", version },
        instructions: "用 Markdown 读写 wiki-agent 文章。查找已有内容用 search_articles，再按需 read_article。列出子页面用 list_articles 并传 parent_id。新建子页面时给 create_article 传 parent_id，父页正文会自动加上子页面链接。正文里缺少子页面链接时用 sync_subpages 补上。补充内容用 append_article。",
      };
    }
    if (method === "ping") return {};
    if (method === "tools/list") return { tools: TOOLS };
    if (method === "tools/call") {
      try {
        const result = await call(params?.name, params?.arguments ?? {});
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result };
      } catch (err) {
        return { content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }], isError: true };
      }
    }
    const error = new Error(`不支持的方法 ${method}`);
    error.code = -32601;
    throw error;
  }

  return async function handle(message) {
    if (!message || typeof message !== "object" || typeof message.method !== "string") {
      return message && "id" in message && !("result" in message) && !("error" in message)
        ? { jsonrpc: "2.0", id: message.id, error: { code: -32600, message: "无效请求" } }
        : null;
    }
    if (message.id === undefined || message.id === null) return null;
    try {
      return { jsonrpc: "2.0", id: message.id, result: await dispatch(message.method, message.params) };
    } catch (err) {
      return { jsonrpc: "2.0", id: message.id, error: { code: err?.code || -32603, message: err?.message || String(err) } };
    }
  };
}

export async function serveMcp({ input = process.stdin, output = process.stdout, ...options } = {}) {
  const handle = createMcpHandler(options);
  const send = (message) => output.write(`${JSON.stringify(message)}\n`);
  const running = new Set();
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "无法解析 JSON" } });
      continue;
    }
    const task = (async () => {
      if (Array.isArray(message)) {
        const replies = (await Promise.all(message.map(handle))).filter(Boolean);
        if (replies.length) send(replies);
        return;
      }
      const reply = await handle(message);
      if (reply) send(reply);
    })().finally(() => running.delete(task));
    running.add(task);
  }
  await Promise.all(running);
}

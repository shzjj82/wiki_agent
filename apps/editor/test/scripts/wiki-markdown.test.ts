import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { documentToMarkdown, lossyBlocks, markdownToDocument, parseCli, saveSession } from "../../scripts/lib/wiki-cli.mjs";
import { withChildLinks } from "../../scripts/lib/wiki-markdown.mjs";
import { searchArticles } from "../../scripts/lib/wiki-search.mjs";

const wikiCli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../scripts/wiki.mjs");

const SOURCE = `# 发布步骤

先看 **说明** 和 \`a_b_c\`，[链接](https://example.com/a_b)。

- 准备
  - 备份
- 执行

| 名称 | 值 |
| --- | --- |
| 端口 | 8080 |

<details>
<summary>参数</summary>

\`\`\`sql
SELECT 1;
SET @n=<数量>;
\`\`\`

</details>`;

describe("wiki cli markdown", () => {
  it("keeps common markdown structures", () => {
    const doc = markdownToDocument(SOURCE);
    expect(doc.blocks.map((block: { type: string }) => block.type)).toEqual(["header", "paragraph", "list", "table", "toggle"]);
    expect(doc.blocks[1].data.text).toContain('<code class="md-inline-code">a_b_c</code>');
    expect(doc.blocks[2].data.items[0].items[0].content).toBe("备份");
    expect(doc.blocks[4].data.blocks[0]).toEqual({ type: "code", data: { code: "SELECT 1;\nSET @n=<数量>;", language: "sql" } });
    expect(documentToMarkdown(doc)).toBe(SOURCE);
    expect(documentToMarkdown({ blocks: [{ type: "pageLink", data: { pageId: "p2", title: "附录" } }] })).toBe("[附录](wiki:p2)");
  });

  it("keeps a trailing hash in headings and reports lossy blocks", () => {
    expect(markdownToDocument("# C#").blocks[0].data.text).toBe("C#");
    expect(lossyBlocks({ blocks: [{ type: "attachment", data: {} }] })).toEqual(["attachment"]);
  });

  it("round-trips subpage links", () => {
    const source = "# 目录\n\n[附录 [一]](wiki:p2)\n\n正文";
    const doc = markdownToDocument(source);
    expect(doc.blocks[1]).toEqual({ type: "pageLink", data: { pageId: "p2", slug: "p2", title: "附录 [一]" } });
    expect(documentToMarkdown(doc)).toBe(source);
    expect(lossyBlocks(doc)).toEqual([]);
    expect(markdownToDocument("- [A](wiki:a)\n- [B](wiki:b)").blocks.map((block: { type: string }) => block.type)).toEqual([
      "pageLink",
      "pageLink",
    ]);
  });

  it("restores and fills subpage links", () => {
    const body = {
      blocks: [
        { id: "x", type: "paragraph", data: { text: "[A &amp; B](wiki:a)" } },
        { type: "toggle", data: { summary: "", blocks: [{ type: "pageLink", data: { pageId: "b", slug: "b", title: "旧" } }] } },
      ],
    };
    const children = [
      { id: "a", title: "A & B" },
      { id: "b", title: "B" },
      { id: "c", title: "C" },
    ];
    const next = withChildLinks(body, children);
    expect(next.blocks[0]).toEqual({ id: "x", type: "pageLink", data: { pageId: "a", slug: "a", title: "A & B" } });
    expect(next.blocks[1].data.blocks[0].data.title).toBe("B");
    expect(next.blocks[2].data.pageId).toBe("c");
    expect(withChildLinks(next, children)).toBe(next);
  });

  it("keeps table column widths", () => {
    const source = ["| 篇 | 主题 |", "| --- | --- |", "| 01 | Fiber |", "<!-- table-widths: 30 70 -->"].join("\n");
    const doc = markdownToDocument(source);
    expect(doc.blocks[0].data.widths).toEqual([30, 70]);
    expect(documentToMarkdown(doc)).toBe(source);
  });

  it("accepts markdown that starts with a dash", () => {
    expect(parseCli(["create", "- 一项"]).positional).toEqual(["create", "- 一项"]);
  });
});

describe("wiki article search", () => {
  const docs = [
    { id: "a", title: "发布步骤", markdown: "# 发布步骤\n\n先备份数据库，再执行迁移。", updatedAt: "2" },
    { id: "b", title: "会议记录", markdown: "# 会议记录\n\n下周讨论登录接口。", updatedAt: "1" },
  ];

  it("finds body text that titles do not contain", () => {
    expect(searchArticles(docs, "备份数据库").map((hit) => hit.id)).toEqual(["a"]);
    expect(searchArticles(docs, "登录接口是哪个")[0]?.id).toBe("b");
    expect(searchArticles(docs, "备份数据库")[0]?.snippet).toContain("备份数据库");
  });
});

describe("wiki cli markdown commands", () => {
  const docs = new Map<string, Record<string, unknown>>();
  let server: http.Server;
  let home = "";
  let base = "";

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        const body = raw ? JSON.parse(raw) : {};
        const url = req.url ?? "";
        let post: Record<string, unknown> | undefined;
        if (req.method === "POST") {
          post = { ...body, id: `d${docs.size + 1}`, updatedAt: "v1" };
          docs.set(String(post.id), post);
        } else if (req.method === "PUT") {
          const id = url.split("/").pop()!;
          post = { ...docs.get(id), ...body, id };
          docs.set(id, post);
        } else if (url.startsWith("/wiki/documents?")) {
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ success: true, data: { posts: [...docs.values()] } }));
          return;
        } else {
          post = docs.get(url.split("/").pop()!);
        }
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ success: Boolean(post), data: { post } }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    home = fs.mkdtempSync(path.join(os.tmpdir(), "wiki-md-"));
    saveSession({ baseUrl: base, token: "t", username: "ada", expiresAt: Date.now() + 3_600_000 }, path.join(home, "session.json"));
  });

  afterAll(() => {
    server.close();
    fs.rmSync(home, { recursive: true, force: true });
  });

  const run = (args: string[], stdin = "") =>
    new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
      const child = spawn(process.execPath, [wikiCli, ...args], { env: { ...process.env, WIKI_HOME: home, WIKI_GATEWAY: base } });
      let out = "";
      let err = "";
      child.stdout.on("data", (chunk) => (out += chunk));
      child.stderr.on("data", (chunk) => (err += chunk));
      child.on("close", (code) => resolve({ code, out, err }));
      child.stdin.end(stdin);
    });

  it("creates, updates and appends markdown", async () => {
    const file = path.join(home, "notes.md");
    fs.writeFileSync(file, SOURCE);
    const created = await run(["create", "--file", file, "--json"]);
    expect(created.code).toBe(0);
    const { id, title } = JSON.parse(created.out);
    expect(title).toBe("发布步骤");
    expect((await run(["read", id])).out.trim()).toBe(SOURCE);

    expect((await run(["update", id, "--append", "## 补充"])).code).toBe(0);
    expect((await run(["read", id])).out).toContain("## 补充");
    expect(docs.get(id)?.baseUpdatedAt).toBe("v1");

    expect((await run(["update", id], "新的正文")).code).toBe(0);
    expect((await run(["read", id])).out.trim()).toBe("# 发布步骤\n\n新的正文");

    const piped = await run(["write", "--md", "--title", "周报", "--json"], "- 完成 A");
    const second = JSON.parse(piped.out);
    expect(second.title).toBe("周报");
    expect((await run(["read", second.id])).out.trim()).toBe("# 周报\n\n- 完成 A");
  }, 20_000);

  it("serves article tools over MCP", async () => {
    const child = spawn(process.execPath, [wikiCli, "mcp"], { env: { ...process.env, WIKI_HOME: home, WIKI_GATEWAY: base } });
    const waiting = new Map<number, (value: any) => void>();
    let buffer = "";
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const reply = JSON.parse(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
        waiting.get(reply.id)?.(reply);
      }
    });
    let seq = 0;
    const rpc = (method: string, params: unknown = {}) =>
      new Promise<any>((resolve) => {
        const id = ++seq;
        waiting.set(id, resolve);
        child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      });
    const tool = async (name: string, args: unknown) => (await rpc("tools/call", { name, arguments: args })).result;
    try {
      const init = await rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } });
      expect(init.result.protocolVersion).toBe("2025-03-26");
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
      const listed = await rpc("tools/list");
      expect(listed.result.tools.map((item: { name: string }) => item.name)).toEqual(
        expect.arrayContaining(["create_article", "search_articles"]),
      );

      const created = (await tool("create_article", { markdown: SOURCE, title: "MCP 文章" })).structuredContent;
      expect(created.title).toBe("MCP 文章");
      await tool("append_article", { id: created.id, markdown: "追加内容" });
      const read = (await tool("read_article", { id: created.id })).structuredContent;
      expect(read.markdown).toContain("```sql");
      expect(read.markdown).toContain("追加内容");
      const found = (await tool("list_articles", { query: "mcp" })).structuredContent;
      expect(found.articles.map((item: { id: string }) => item.id)).toEqual([created.id]);
      expect((await tool("list_articles", { query: "追加内容" })).structuredContent.articles).toEqual([]);
      const hits = (await tool("search_articles", { query: "追加内容" })).structuredContent;
      expect(hits.articles.map((item: { id: string }) => item.id)).toEqual([created.id]);
      expect(hits.articles[0].snippet).toContain("追加内容");
      expect(hits.articles[0]).toHaveProperty("parentId");
      expect((await tool("search_articles", { query: "备份参数怎么写" })).structuredContent.articles[0].id).toBe(created.id);
      await tool("update_article", { id: created.id, markdown: "替换后" });
      expect((await tool("read_article", { id: created.id })).structuredContent.markdown).toBe("# MCP 文章\n\n替换后");
      expect((await tool("search_articles", { query: "追加内容" })).structuredContent.articles).toEqual([]);
      expect((await tool("search_articles", { query: "替换后" })).structuredContent.articles[0].id).toBe(created.id);
      expect((await tool("search_articles", {})).isError).toBe(true);
      const subpage = (await tool("create_article", { markdown: "子页正文", title: "附录", parent_id: created.id })).structuredContent;
      const parent = (await tool("read_article", { id: created.id })).structuredContent;
      expect(parent.children.map((item: { id: string }) => item.id)).toEqual([subpage.id]);
      expect(parent.markdown).toContain(`[附录](wiki:${subpage.id})`);
      const nested = (await tool("read_article", { id: subpage.id })).structuredContent;
      expect(nested.parentId).toBe(created.id);
      expect((await tool("list_articles", { parent_id: created.id })).structuredContent.articles.map((item: { id: string }) => item.id)).toEqual([
        subpage.id,
      ]);
      const links = () =>
        (docs.get(created.id)?.body as { blocks: { type: string; data: { pageId?: string } }[] }).blocks
          .filter((block) => block.type === "pageLink")
          .map((block) => block.data.pageId);
      expect((await tool("update_article", { id: created.id, markdown: parent.markdown })).isError).toBeUndefined();
      expect(links()).toEqual([subpage.id]);
      await tool("update_article", { id: created.id, markdown: "只剩正文" });
      expect(links()).toEqual([subpage.id]);

      const stored = docs.get(created.id)!;
      stored.body = { blocks: [{ type: "paragraph", data: { text: `[附录](wiki:${subpage.id})` } }] };
      expect((await tool("sync_subpages", { id: created.id })).structuredContent.updated).toBe(true);
      expect(links()).toEqual([subpage.id]);
      expect((await tool("sync_subpages", { id: created.id })).structuredContent.updated).toBe(false);

      const batch = await Promise.all(
        ["一", "二", "三"].map((title) => tool("create_article", { markdown: title, title, parent_id: created.id })),
      );
      expect(links()).toEqual(expect.arrayContaining(batch.map((item) => item.structuredContent.id)));
      expect((await tool("create_article", { markdown: "孤儿", parent_id: "missing" })).isError).toBe(true);
      expect((await tool("create_article", {})).isError).toBe(true);
      expect((await rpc("unknown")).error.code).toBe(-32601);
    } finally {
      child.stdin.end();
    }
    const config = JSON.parse((await run(["mcp", "config"])).out);
    expect(config.mcpServers["wiki-agent"].args.at(-1)).toBe("mcp");
  }, 20_000);

  it("rejects empty markdown", async () => {
    const result = await run(["create"], "   ");
    expect(result.code).toBe(1);
    expect(result.err).toContain("Markdown 内容是空的");
  });
});

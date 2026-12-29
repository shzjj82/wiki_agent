import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeDesktopServer, isLoopbackHost, startDesktopServer } from "../../server/desktopServer.ts";

afterEach(async () => {
  await closeDesktopServer();
});

function request(
  port: number,
  pathname: string,
  headers: Record<string, string> = {},
  init: { method?: string; body?: string } = {},
): Promise<http.IncomingMessage & { body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: pathname,
        method: init.method ?? "GET",
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        res.on("end", () => {
          resolve(Object.assign(res, { body: Buffer.concat(chunks).toString("utf8") }));
        });
      },
    );
    req.on("error", reject);
    req.end(init.body);
  });
}

describe("desktop server startup helpers", () => {
  it("treats loopback hosts as local", () => {
    expect(isLoopbackHost("127.0.0.1:47321")).toBe(true);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("[::1]:47321")).toBe(true);
    expect(isLoopbackHost("wiki.championsea.online")).toBe(false);
  });

  it("serves /health and skips gzip for loopback hosts", async () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), "wiki-agent-dist-"));
    fs.writeFileSync(path.join(dist, "version.json"), JSON.stringify({ version: "1.8.6" }));
    fs.writeFileSync(path.join(dist, "index.html"), "<html>app</html>");
    fs.writeFileSync(path.join(dist, "app.js"), "console.log('hello world hello world hello world')");

    const port = await startDesktopServer(dist);
    // startDesktopServer 自己 listen，测试里用返回端口访问。
    const health = await request(port, "/health");
    expect(health.statusCode).toBe(200);
    expect(JSON.parse(health.body)).toEqual({ ok: true, app: "wiki-agent", version: "1.8.6" });

    const local = await request(port, "/app.js", {
      host: `127.0.0.1:${port}`,
      "accept-encoding": "gzip",
    });
    expect(local.statusCode).toBe(200);
    expect(local.headers["content-encoding"]).toBeUndefined();
    expect(local.body).toContain("hello world");

    const remote = await request(port, "/app.js", {
      host: "wiki.example",
      "accept-encoding": "gzip",
    });
    expect(remote.statusCode).toBe(200);
    expect(remote.headers["content-encoding"]).toBe("gzip");
  });

  it("serves the app for page addresses and keeps 404 for missing files", async () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), "wiki-agent-dist-"));
    fs.writeFileSync(path.join(dist, "index.html"), "<html>app</html>");
    const port = await startDesktopServer(dist);
    const page = { accept: "text/html,application/xhtml+xml" };

    for (const pathname of ["/app/team/t1", "/app/mcp", "/login", "/s/token", "/some-old-page"]) {
      const res = await request(port, pathname, page);
      expect(res.statusCode, pathname).toBe(200);
      expect(res.body).toContain("app");
    }
    const slash = await request(port, "/login/?redirect=%2Fapp", page);
    expect(slash.statusCode).toBe(308);
    expect(slash.headers.location).toBe("/login?redirect=%2Fapp");

    expect((await request(port, "/assets/gone.js", page)).statusCode).toBe(404);
    expect((await request(port, "/some-old-page", { accept: "application/json" })).statusCode).toBe(404);
    expect((await request(port, "/app/%E0%A4%A", page)).statusCode).toBe(400);
  });

  it("serves remote MCP over HTTP and rejects missing tokens", async () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), "wiki-agent-dist-"));
    fs.writeFileSync(path.join(dist, "index.html"), "<html>app</html>");
    const port = await startDesktopServer(dist);

    const denied = await request(port, "/mcp", { "content-type": "application/json" }, {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }),
    });
    expect(denied.statusCode).toBe(401);
    expect(JSON.parse(denied.body).message).toContain("访问令牌");

    const auth = { authorization: "Bearer test-token", "content-type": "application/json", accept: "application/json" };
    const init = await request(port, "/mcp", auth, {
      method: "POST",
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } },
      }),
    });
    expect(init.statusCode).toBe(200);
    expect(JSON.parse(init.body).result.serverInfo.name).toBe("wiki-agent");

    const listed = await request(port, "/mcp", auth, {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    expect(listed.statusCode).toBe(200);
    expect(JSON.parse(listed.body).result.tools.map((item: { name: string }) => item.name)).toEqual(
      expect.arrayContaining(["search_articles", "list_articles", "read_article"]),
    );

    const stdio = await request(port, "/mcp/stdio-config", { host: `127.0.0.1:${port}` });
    expect(stdio.statusCode).toBe(200);
    expect(JSON.parse(stdio.body).data.args.at(-1)).toBe("mcp");

    const remoteStdio = await request(port, "/mcp/stdio-config", { host: "wiki.example" });
    expect(remoteStdio.statusCode).toBe(404);
  });

  it("forwards websocket data in both directions", async () => {
    const gateway = http.createServer();
    gateway.on("upgrade", (_req, socket, head) => {
      socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\nhello");
      if (head.length) socket.write(`echo:${head.toString()}`);
      socket.on("data", (chunk: Buffer) => socket.write(`echo:${chunk.toString()}`));
    });
    await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
    const address = gateway.address() as net.AddressInfo;
    const before = process.env.GATEWAY_BASE_URL;
    process.env.GATEWAY_BASE_URL = `http://127.0.0.1:${address.port}`;
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), "wiki-agent-dist-"));
    fs.writeFileSync(path.join(dist, "index.html"), "<html>app</html>");
    try {
      const port = await startDesktopServer(dist);
      const received = await new Promise<string>((resolve, reject) => {
        let text = "";
        const client = net.connect(port, "127.0.0.1", () => {
          client.write(
            `GET /wiki/notifications/socket?token=t HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\nping`,
          );
        });
        client.on("data", (chunk) => {
          text += chunk.toString();
          if (text.includes("hello") && text.includes("echo:ping")) {
            client.destroy();
            resolve(text);
          }
        });
        client.on("error", reject);
      });
      expect(received).toContain("101");
    } finally {
      if (before === undefined) delete process.env.GATEWAY_BASE_URL;
      else process.env.GATEWAY_BASE_URL = before;
      gateway.close();
    }
  });
});

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closeDesktopServer, isLoopbackHost, startDesktopServer } from "../../server/desktopServer.ts";

afterEach(async () => {
  await closeDesktopServer();
});

function request(port: number, pathname: string, headers: Record<string, string> = {}): Promise<http.IncomingMessage & { body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: pathname,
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
    req.end();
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
});

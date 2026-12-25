import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  accessStillValid,
  consumeSseText,
  createSseState,
  documentToMarkdown,
  envelopeError,
  installCli,
  loadSession,
  markdownToDocument,
  parseCli,
  printTree,
  resolveGateway,
  saveSession,
  titleFromMarkdown,
  wikiHeaders,
  withPageContext,
} from "../../scripts/lib/wiki-cli.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const wikiCli = path.resolve(here, "../../scripts/wiki.mjs");

describe("wiki cli args", () => {
  it("parses write flags and keeps the prompt", () => {
    const { flags, positional } = parseCli(["write", "写一篇周报", "--save", "--page", "p1", "--out", "draft.md"]);
    expect(positional).toEqual(["write", "写一篇周报"]);
    expect(flags.save).toBe(true);
    expect(flags.page).toBe("p1");
    expect(flags.out).toBe("draft.md");
  });

  it("rejects unknown flags", () => {
    expect(() => parseCli(["--nope"])).toThrow(/未知参数/);
  });
});

describe("wiki cli gateway and session", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
    dirs.length = 0;
  });

  it("prefers flag, then WIKI_GATEWAY, then session", () => {
    expect(
      resolveGateway({
        flag: "https://flag.example/",
        sessionBase: "https://session.example",
        env: { WIKI_GATEWAY: "https://env.example", GATEWAY_BASE_URL: "http://127.0.0.1:3000" },
      }),
    ).toBe("https://flag.example");
    expect(
      resolveGateway({
        sessionBase: "https://session.example",
        env: { WIKI_GATEWAY: "https://env.example/" },
      }),
    ).toBe("https://env.example");
    expect(resolveGateway({ sessionBase: "https://session.example/", env: {} })).toBe("https://session.example");
    expect(resolveGateway({ env: {} })).toBe("https://api.championsea.online");
  });

  it("stores the session with private permissions", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wiki-cli-"));
    dirs.push(dir);
    const file = path.join(dir, "session.json");
    saveSession(
      {
        baseUrl: "https://api.example.com",
        token: "tok",
        username: "ada",
        accountId: "a1",
        refreshToken: "ref",
        expiresAt: Date.now() + 60_000,
      },
      file,
    );
    const loaded = loadSession(file);
    expect(loaded?.username).toBe("ada");
    expect(loaded?.token).toBe("tok");
    if (process.platform !== "win32") {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
  });

  it("treats a token near expiry as invalid", () => {
    expect(accessStillValid({ token: "t", expiresAt: Date.now() + 10_000 })).toBe(false);
    expect(accessStillValid({ token: "t", expiresAt: Date.now() + 120_000 })).toBe(true);
    expect(accessStillValid({ token: "t", expiresAt: 0 })).toBe(true);
  });
});

describe("wiki cli markdown and sse", () => {
  it("converts markdown into editor blocks and back", () => {
    const source = "# 周末徒步\n\n带上水和地图。\n\n- 出发\n- 返回\n";
    const doc = markdownToDocument(source);
    expect(doc.blocks[0]).toMatchObject({ type: "header", data: { level: 1 } });
    expect(titleFromMarkdown(source)).toBe("周末徒步");
    const markdown = documentToMarkdown(doc);
    expect(markdown).toContain("# 周末徒步");
    expect(markdown).toContain("- 出发");
  });

  it("reads streamed chat deltas", () => {
    const state = createSseState();
    const first = consumeSseText(state, 'data: {"delta":"你好"}\n\ndata: {"delta":"，世界"');
    expect(first).toEqual(["你好"]);
    const second = consumeSseText(state, '}\n\ndata: {"conversationId":"c1"}\n\ndata: [DONE]\n\n');
    expect(second).toEqual(["，世界"]);
    expect(state.reply).toBe("你好，世界");
    expect(state.conversationId).toBe("c1");
    expect(state.done).toBe(true);
  });

  it("attaches page context for writing", () => {
    const prompt = withPageContext("改短一点", {
      title: "草稿",
      body: { blocks: [{ type: "paragraph", data: { text: "很长的一段" } }] },
    });
    expect(prompt).toContain("改短一点");
    expect(prompt).toContain("草稿");
    expect(prompt).toContain("很长的一段");
  });

  it("prints a page tree", () => {
    expect(
      printTree([
        { id: "a", title: "根", parentId: null },
        { id: "b", title: "子", parentId: "a" },
      ]),
    ).toEqual(["根  a", "  子  b"]);
  });

  it("sends the wiki app code", () => {
    expect(wikiHeaders()["X-App-Code"]).toBe("wiki");
  });

  it("keeps the server login error instead of treating it as a missing session", () => {
    expect(envelopeError({ status: 401 }, { message: "用户名或密码错误" }, "登录失败")).toBe("用户名或密码错误");
    expect(envelopeError({ status: 401 }, { message: "UNAUTHORIZED" })).toBe("请先登录");
  });
});

describe("wiki cli process", () => {
  it("prints help with the wiki-agent command name", () => {
    const result = spawnSync(process.execPath, [wikiCli, "help"], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("wiki-agent");
    expect(result.stdout).toContain("login");
    expect(result.stdout).toContain("write");
    expect(result.stdout).toContain("logout");
    expect(result.stdout).not.toContain("pnpm wiki");
  });

  it("installs a launcher named wiki-agent", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wiki-cli-bin-"));
    const installed = installCli({ binDir: dir, entry: wikiCli });
    const result =
      process.platform === "win32"
        ? spawnSync(installed.launcher, ["help"], { encoding: "utf8", shell: true })
        : spawnSync(installed.launcher, ["help"], { encoding: "utf8" });
    fs.rmSync(dir, { recursive: true, force: true });
    expect(installed.launcher.endsWith(process.platform === "win32" ? "wiki-agent.cmd" : "wiki-agent")).toBe(true);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("wiki-agent login");
  });

  it("reports logged-out status without failing", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wiki-cli-status-"));
    const result = spawnSync(process.execPath, [wikiCli, "status"], {
      encoding: "utf8",
      env: { ...process.env, WIKI_HOME: dir, WIKI_GATEWAY: "https://api.example.com" },
    });
    fs.rmSync(dir, { recursive: true, force: true });
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("未登录");
  });
});

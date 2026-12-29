#!/usr/bin/env node
/**
 * wiki-agent 命令行：登录、登出、写作、问答。
 *
 * 用法：
 *   wiki-agent                     # 交互写作
 *   wiki-agent login
 *   wiki-agent logout
 *   wiki-agent create --file notes.md
 *   wiki-agent write "写一篇周报"
 *   wiki-agent ask "知识库里有哪些部署说明"
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { stdin as input, stdout as output, stderr } from "node:process";
import {
  ASK_SYSTEM,
  CLI_BUNDLED,
  CLI_NAME,
  COMMANDS,
  WRITE_SYSTEM,
  chatStatus,
  clearSession,
  cliEntryPath,
  createDocument,
  documentToMarkdown,
  installCli,
  listDocuments,
  loadDocument,
  loadRepoEnv,
  loadSession,
  loginRemote,
  logoutRemote,
  lossyBlocks,
  markdownToDocument,
  parseCli,
  parseMarkdown,
  prepareSession,
  printTree,
  resolveGateway,
  saveDocument,
  saveSession,
  sessionPath,
  streamChat,
  titleFromMarkdown,
  uninstallCli,
  withPageContext,
} from "./lib/wiki-cli.mjs";
import { createArticle, updateArticle } from "./lib/wiki-article.mjs";
import { cliLaunchCommand } from "./lib/cli-install.mjs";
import { serveMcp } from "./lib/wiki-mcp.mjs";

loadRepoEnv();

const COLOR = output.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (COLOR ? `\u001b[${code}m${s}\u001b[0m` : String(s));
const dim = paint("2");
const bold = paint("1");
const green = paint("32");
const yellow = paint("33");
const red = paint("31");
const cyan = paint("36");

function fail(message, code = 1) {
  stderr.write(`${red("✗")} ${message}\n`);
  process.exit(code);
}

function note(message) {
  stderr.write(`${message}\n`);
}

function ok(message) {
  stderr.write(`${green("✓")} ${message}\n`);
}

function helpText() {
  return `${bold("wiki-agent 命令行")}

${bold("用法")}  ${CLI_NAME} [命令] [参数]
       ${CLI_NAME} "直接写作的内容"

${bold("命令")}
  ${cyan("install")}                安装全局 ${CLI_NAME} 命令
  ${cyan("uninstall")}              移除全局 ${CLI_NAME} 命令
  ${cyan("login")}                  登录。终端里会隐藏输入密码
                     ${dim("--username 用户名；也可用 WIKI_USERNAME / WIKI_PASSWORD")}
  ${cyan("logout")}                 退出登录，并清掉本机会话
  ${cyan("whoami")}                 当前登录用户
  ${cyan("status")}                 登录状态、网关、写作服务
  ${cyan("ls")}                     列出自己的文章
  ${cyan("read")} <id>              阅读一篇文章
  ${cyan("create")} [Markdown]      用 Markdown 新建文章
                     ${dim("--file 文件.md；--title 标题；--parent id 放到某篇下面")}
  ${cyan("update")} <id> [Markdown] 用 Markdown 替换文章内容
                     ${dim("--file 文件.md；--append 追加到文末")}
  ${cyan("edit")} <id>              在终端编辑器里用 Markdown 修改文章
  ${cyan("mcp")}                    启动 MCP 服务，供 AI 客户端读写文章
                     ${dim("mcp config 输出客户端配置")}
  ${cyan("write")} [内容]           让 AI 写作，结果打到标准输出
                     ${dim("--page id 带上该文；--save 写入知识库；--out 文件")}
  ${cyan("ask")} [问题]             问知识库（默认打开检索）
  ${cyan("chat")}                   交互写作，与不带参数相同

${bold("Markdown 输入")}
  --file <文件>          读取 Markdown 文件，- 表示标准输入
  --md                   让 write 直接把输入当作 Markdown 保存
  --title <标题>         文章标题
  --parent <id>          新建到指定文章下面
  --append               追加到文章末尾
  也可以用管道传入；在终端里不带内容时会打开 $EDITOR

${bold("写作参数")}
  --page <id>            把指定文章当作上下文；配合 --save 时写回这一页
  --save                 把回复存成新文章；若同时给了 --page 则更新该页
  --title <标题>         保存时使用的标题
  --out <文件>           把 Markdown 回复写到文件
  --rag                  写作时也检索知识库
  --json                 结束时在标准错误输出 JSON 摘要
  --gateway <地址>       覆盖网关，例如 http://127.0.0.1:3000

${bold("环境")}
  会话文件  ${sessionPath()}
${
    CLI_BUNDLED
      ? "  网关      WIKI_GATEWAY，否则使用桌面端的网关"
      : "  网关      WIKI_GATEWAY，否则仓库 .env 的 GATEWAY_BASE_URL，否则生产网关\n  发版部署仍用 pnpm ed，和这个命令分开"
  }

${bold("例子")}
  ${CLI_NAME} login
  ${CLI_NAME} create --file notes.md
  cat notes.md | ${CLI_NAME} create
  ${CLI_NAME} update <id> --append "## 补充"
  ${CLI_NAME} write "写一篇关于周末徒步的短文" --save
  ${CLI_NAME} ask "登录接口是哪个"
  ${CLI_NAME} "把这段改成更口语" --page <id>
`;
}

function readHidden(promptText) {
  return new Promise((resolve, reject) => {
    if (!input.isTTY) {
      resolve("");
      return;
    }
    stderr.write(promptText);
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    let value = "";
    const onData = (chunk) => {
      const text = String(chunk);
      for (const ch of text) {
        if (ch === "\n" || ch === "\r" || ch === "\u0004") {
          cleanup();
          stderr.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          cleanup();
          stderr.write("\n");
          reject(new Error("已取消"));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        if (ch >= " ") value += ch;
      }
    };
    const cleanup = () => {
      input.setRawMode(false);
      input.pause();
      input.removeListener("data", onData);
    };
    input.on("data", onData);
  });
}

function askLine(promptText) {
  const rl = readline.createInterface({ input, output: stderr });
  return new Promise((resolve) => {
    rl.question(promptText, (answer) => {
      rl.close();
      resolve(String(answer || "").trim());
    });
  });
}

async function readStdinText() {
  if (input.isTTY) return "";
  const chunks = [];
  for await (const chunk of input) chunks.push(chunk);
  return Buffer.concat(chunks.map((item) => (Buffer.isBuffer(item) ? item : Buffer.from(item)))).toString("utf8");
}

function currentGateway(flags, session) {
  return resolveGateway({ flag: flags.gateway, sessionBase: session?.baseUrl || "" });
}

function requireSession(flags) {
  const session = loadSession();
  if (!session) fail(`请先运行 ${CLI_NAME} login`);
  session.baseUrl = currentGateway(flags, session);
  return session;
}

async function ensureReady(session) {
  const ready = await prepareSession(session, saveSession);
  if (!ready?.token) {
    clearSession();
    fail(`登录已过期，请重新运行 ${CLI_NAME} login`);
  }
  Object.assign(session, ready);
  return session;
}

function cmdInstall(flags) {
  const result = installCli({ auto: flags.auto });
  if (result.skipped) return;
  ok(`已安装 ${result.launcher}`);
  if (!result.onPath) {
    note(`把 ${result.binDir} 加进 PATH 后，就可以直接运行 ${CLI_NAME}`);
  } else if (result.pathAdded) {
    note(`重新打开终端后，就可以直接运行 ${CLI_NAME}`);
  }
}

function cmdUninstall(flags) {
  const result = uninstallCli({ auto: flags.auto });
  if (result.removed) ok(`已移除 ${result.launcher}`);
  else note(`没有找到已安装的 ${CLI_NAME}`);
}

async function cmdLogin(flags, positional) {
  const username =
    flags.username ||
    positional[0] ||
    process.env.WIKI_USERNAME ||
    (input.isTTY ? await askLine("用户名: ") : "");
  if (!username) fail("请提供用户名");
  let password = flags.password || process.env.WIKI_PASSWORD || "";
  if (!password) {
    if (!input.isTTY) fail("非交互登录请设置 WIKI_PASSWORD 或传入 --password");
    password = await readHidden("密码: ");
  }
  if (!password) fail("请输入密码");
  const baseUrl = currentGateway(flags, loadSession());
  const session = await loginRemote({ baseUrl, username, password });
  saveSession(session);
  ok(`已登录 ${session.username}  ${dim(baseUrl)}`);
}

async function cmdLogout() {
  const session = loadSession();
  if (session) await logoutRemote(session);
  clearSession();
  ok("已退出登录");
}

async function cmdWhoami(flags) {
  const session = requireSession(flags);
  await ensureReady(session);
  output.write(`${session.username || "（未知用户）"}\n`);
}

async function cmdStatus(flags) {
  const session = loadSession();
  const gateway = currentGateway(flags, session);
  note(`${bold("会话")}  ${sessionPath()}`);
  note(`${bold("网关")}  ${gateway}`);
  if (!session) {
    note(`${yellow("未登录")}  运行 ${CLI_NAME} login`);
    return;
  }
  try {
    await ensureReady(session);
  } catch (err) {
    note(`${yellow("登录失效")}  ${err instanceof Error ? err.message : err}`);
    return;
  }
  note(`${bold("用户")}  ${session.username || "（未知）"}`);
  const status = await chatStatus(session);
  if (status.enabled) note(`${bold("写作")}  可用${status.model ? `  ${status.model}` : ""}`);
  else note(`${bold("写作")}  ${status.reason || "不可用"}`);
}

async function cmdLs(flags) {
  const session = requireSession(flags);
  await ensureReady(session);
  const nodes = await listDocuments(session);
  if (!nodes.length) {
    note("还没有文章");
    return;
  }
  if (flags.json) {
    output.write(`${JSON.stringify(nodes, null, 2)}\n`);
    return;
  }
  for (const line of printTree(nodes)) output.write(`${line}\n`);
}

async function cmdRead(flags, positional) {
  const id = positional[0] || flags.page;
  if (!id) fail(`用法：${CLI_NAME} read <文章 id>`);
  const session = requireSession(flags);
  await ensureReady(session);
  const page = await loadDocument(session, id);
  const markdown = documentToMarkdown(page.body);
  if (flags.json) {
    output.write(`${JSON.stringify({ id: page.id, title: page.title, markdown }, null, 2)}\n`);
    return;
  }
  const titled = page.body.blocks[0]?.type === "header" && markdown.startsWith("#");
  output.write(titled ? `${markdown}\n` : `# ${page.title}\n\n${markdown}\n`);
}

function attachAbort() {
  const controller = new AbortController();
  const onInt = () => controller.abort();
  process.on("SIGINT", onInt);
  return {
    signal: controller.signal,
    dispose() {
      process.off("SIGINT", onInt);
    },
  };
}

async function runModel(session, { prompt, pageId, rag, system, conversationId, messages, onDelta }) {
  let page = null;
  if (pageId) page = await loadDocument(session, pageId);
  const content = withPageContext(prompt, page);
  const history = (messages?.length ? messages : [{ role: "user", content: prompt }]).map((item) => ({ ...item }));
  history[history.length - 1] = { role: "user", content };
  const abort = attachAbort();
  try {
    return await streamChat(session, {
      messages: history,
      system,
      rag,
      conversationId,
      signal: abort.signal,
      onDelta,
    });
  } finally {
    abort.dispose();
  }
}

async function persistReply(session, flags, reply, pageId) {
  const title = flags.title || titleFromMarkdown(reply);
  const body = markdownToDocument(reply);
  if (pageId && flags.save) {
    const page = await loadDocument(session, pageId);
    const saved = await saveDocument(session, { ...page, title: flags.title || page.title || title, body });
    note(`已更新文章 ${saved.title}  ${saved.id}`);
    return saved;
  }
  const created = await createDocument(session, { title, body });
  note(`已新建文章 ${created.title}  ${created.id}`);
  return created;
}

async function finishWrite(session, flags, result, { pageId, streamed }) {
  if (!streamed) output.write(`${result.reply}\n`);
  else if (!result.reply.endsWith("\n")) output.write("\n");
  if (flags.out) {
    const file = path.resolve(flags.out);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, result.reply.endsWith("\n") ? result.reply : `${result.reply}\n`, "utf8");
    note(`已写入 ${file}`);
  }
  let saved = null;
  if (flags.save) saved = await persistReply(session, flags, result.reply, pageId);
  if (flags.json) {
    note(
      JSON.stringify({
        reply: result.reply,
        conversationId: result.conversationId || undefined,
        pageId: saved?.id,
        sources: result.sources?.length ? result.sources : undefined,
      }),
    );
  }
  return saved;
}

function editInTerminal(initial) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wiki-agent-"));
  const file = path.join(dir, "article.md");
  fs.writeFileSync(file, initial, "utf8");
  const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === "win32" ? "notepad" : "vi");
  try {
    const result = spawnSync(`${editor} "${file}"`, { stdio: "inherit", shell: true });
    if (result.status !== 0) throw new Error(`编辑器 ${editor} 没有正常退出`);
    return fs.readFileSync(file, "utf8");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function readMarkdownInput(flags, positional) {
  let file = flags.file;
  if (!file && positional.length === 1 && /\.(md|markdown|txt)$/i.test(positional[0]) && fs.existsSync(positional[0])) {
    file = positional[0];
  }
  if (file && file !== "-") {
    const resolved = path.resolve(file);
    if (!fs.existsSync(resolved)) fail(`找不到文件 ${file}`);
    return { source: fs.readFileSync(resolved, "utf8").replace(/^\uFEFF/, ""), name: path.basename(resolved).replace(/\.[^.]+$/, "") };
  }
  if (file === "-" || (positional.length === 1 && positional[0] === "-")) return { source: await readStdinText(), name: "" };
  if (positional.length) return { source: positional.join(" "), name: "" };
  if (!input.isTTY) return { source: await readStdinText(), name: "" };
  return { source: editInTerminal(flags.title ? `# ${flags.title}\n\n` : ""), name: "" };
}

function reportSaved(flags, saved, action) {
  ok(`已${action}文章 ${saved.title}  ${saved.id}`);
  if (saved.warning) note(saved.warning);
  if (flags.json) output.write(`${JSON.stringify({ id: saved.id, title: saved.title })}\n`);
}

async function cmdCreate(flags, positional) {
  const session = requireSession(flags);
  await ensureReady(session);
  const { source, name } = await readMarkdownInput(flags, positional);
  const saved = await keepDraftOnError(source, () =>
    createArticle(session, { markdown: source, title: flags.title, parentId: flags.parent || null, fallbackTitle: name }),
  );
  reportSaved(flags, saved, "新建");
}

async function keepDraftOnError(source, save) {
  if (!parseMarkdown(source).length) fail("Markdown 内容是空的");
  try {
    return await save();
  } catch (err) {
    const draft = path.join(os.tmpdir(), `wiki-agent-draft-${Date.now()}.md`);
    fs.writeFileSync(draft, source, "utf8");
    note(`内容已暂存到 ${draft}`);
    throw err;
  }
}

async function saveMarkdown(session, flags, page, source) {
  const saved = await keepDraftOnError(source, () =>
    updateArticle(session, page, { markdown: source, title: flags.title, append: flags.append }),
  );
  reportSaved(flags, saved, "更新");
}

async function cmdMcp(flags, positional) {
  if (positional[0] === "config") {
    const { command, args } = cliLaunchCommand({ entry: cliEntryPath(), bundled: CLI_BUNDLED });
    const server = { command, args: [...args, "mcp", ...(flags.gateway ? ["--gateway", flags.gateway] : [])] };
    output.write(`${JSON.stringify({ mcpServers: { [CLI_NAME]: server } }, null, 2)}\n`);
    return;
  }
  if (positional[0]) fail(`用法：${CLI_NAME} mcp [config]`);
  // 标准输出只留给 MCP 协议
  console.log = console.error;
  console.info = console.error;
  await serveMcp({ gateway: flags.gateway });
}

async function cmdUpdate(flags, positional) {
  const id = flags.page || positional[0];
  if (!id) fail(`用法：${CLI_NAME} update <文章 id> [Markdown]`);
  const rest = flags.page ? positional : positional.slice(1);
  const session = requireSession(flags);
  await ensureReady(session);
  if (!flags.file && !rest.length && input.isTTY) return cmdEdit(flags, [id]);
  const page = await loadDocument(session, id);
  const { source } = await readMarkdownInput(flags, rest);
  await saveMarkdown(session, flags, page, source);
}

async function cmdEdit(flags, positional) {
  const id = positional[0] || flags.page;
  if (!id) fail(`用法：${CLI_NAME} edit <文章 id>`);
  if (!input.isTTY) fail(`edit 需要在终端里运行；脚本里请用 ${CLI_NAME} update`);
  const session = requireSession(flags);
  await ensureReady(session);
  const page = await loadDocument(session, id);
  const lossy = lossyBlocks(page.body);
  if (lossy.length && !flags.force) {
    fail(`这篇文章含有 Markdown 无法保留的内容（${lossy.join("、")}）。可以用 update --append 追加，或加 --force 继续`);
  }
  const before = `${documentToMarkdown(page.body)}\n`;
  const after = editInTerminal(before);
  if (after.trim() === before.trim() && !flags.title) {
    note("没有改动");
    return;
  }
  await saveMarkdown(session, { ...flags, append: false }, page, after);
}

async function cmdWrite(flags, positional, { rag = false, system = WRITE_SYSTEM } = {}) {
  if (!rag && (flags.md || flags.file)) {
    return flags.page ? cmdUpdate(flags, positional) : cmdCreate(flags, positional);
  }
  const session = requireSession(flags);
  await ensureReady(session);
  let prompt = positional.join(" ").trim();
  if (!prompt) prompt = (await readStdinText()).trim();
  if (!prompt) fail(rag ? "请写下要问的问题" : "请写下要写的内容");
  let streamed = false;
  const result = await runModel(session, {
    prompt,
    pageId: flags.page,
    rag: rag || flags.rag,
    system,
    onDelta: (delta) => {
      streamed = true;
      output.write(delta);
    },
  });
  await finishWrite(session, flags, result, { pageId: flags.page, streamed });
}

async function cmdAsk(flags, positional) {
  return cmdWrite(flags, positional, { rag: true, system: ASK_SYSTEM });
}

function replHelp() {
  note(`交互命令：
  /help              查看帮助
  /ls                列出文章
  /read <id>         阅读文章
  /page <id>         后续写作带上这篇文章；/page 清空
  /ask <问题>        问知识库
  /save              把上一轮回复存进知识库
  /out <文件>        把上一轮回复写到文件
  /new               开始新对话
  /status            查看登录和写作服务
  /logout            退出登录
  /exit              离开`);
}

async function cmdChat(flags) {
  let session = loadSession();
  if (!session) {
    if (!input.isTTY) fail(`请先运行 ${CLI_NAME} login`);
    note("还没登录，先登录再写作。");
    await cmdLogin(flags, []);
    session = loadSession();
  }
  session.baseUrl = currentGateway(flags, session);
  await ensureReady(session);
  note(`${cyan("wiki")}  ${session.username}  ${dim(session.baseUrl)}`);
  note(dim("直接输入开始写作。/help 查看命令，/exit 退出。"));

  const rl = readline.createInterface({ input, output, prompt: "wiki› " });
  let pageId = flags.page || "";
  let conversationId = "";
  let messages = [];
  let lastReply = "";

  rl.prompt();
  for await (const raw of rl) {
    const line = String(raw || "").trim();
    if (!line) {
      rl.prompt();
      continue;
    }
    if (line === "/exit" || line === "/quit") break;
    if (line === "/help") {
      replHelp();
      rl.prompt();
      continue;
    }
    try {
      if (line === "/ls") {
        const nodes = await listDocuments(session);
        if (!nodes.length) note("还没有文章");
        else for (const item of printTree(nodes)) note(item);
      } else if (line.startsWith("/read ")) {
        const page = await loadDocument(session, line.slice(6).trim());
        note(`# ${page.title}\n\n${documentToMarkdown(page.body)}`);
      } else if (line === "/page" || line.startsWith("/page ")) {
        pageId = line === "/page" ? "" : line.slice(6).trim();
        note(pageId ? `后续写作会带上文章 ${pageId}` : "已取消文章上下文");
      } else if (line === "/new") {
        conversationId = "";
        messages = [];
        lastReply = "";
        note("已开始新对话");
      } else if (line === "/status") {
        await cmdStatus(flags);
      } else if (line === "/logout") {
        await cmdLogout();
        break;
      } else if (line === "/save") {
        if (!lastReply) note("还没有可保存的回复");
        else await persistReply(session, { ...flags, save: true }, lastReply, pageId);
      } else if (line.startsWith("/out ")) {
        if (!lastReply) note("还没有可写出的回复");
        else {
          const file = path.resolve(line.slice(5).trim());
          fs.writeFileSync(file, lastReply.endsWith("\n") ? lastReply : `${lastReply}\n`, "utf8");
          note(`已写入 ${file}`);
        }
      } else if (line.startsWith("/ask ") || line === "/ask") {
        const prompt = line === "/ask" ? "" : line.slice(5).trim();
        if (!prompt) note("用法：/ask 问题");
        else {
          messages.push({ role: "user", content: prompt });
          try {
            const result = await runModel(session, {
              prompt,
              pageId,
              rag: true,
              system: ASK_SYSTEM,
              conversationId,
              messages,
              onDelta: (delta) => output.write(delta),
            });
            output.write(result.reply.endsWith("\n") ? "" : "\n");
            lastReply = result.reply;
            conversationId = result.conversationId || conversationId;
            messages.push({ role: "assistant", content: result.reply });
          } catch (err) {
            messages.pop();
            throw err;
          }
        }
      } else if (line.startsWith("/")) {
        note("不认识这个命令，输入 /help");
      } else {
        messages.push({ role: "user", content: line });
        try {
          const result = await runModel(session, {
            prompt: line,
            pageId,
            rag: flags.rag,
            system: WRITE_SYSTEM,
            conversationId,
            messages,
            onDelta: (delta) => output.write(delta),
          });
          output.write(result.reply.endsWith("\n") ? "" : "\n");
          lastReply = result.reply;
          conversationId = result.conversationId || conversationId;
          messages.push({ role: "assistant", content: result.reply });
        } catch (err) {
          messages.pop();
          throw err;
        }
      }
    } catch (err) {
      note(`${red("✗")} ${err instanceof Error ? err.message : err}`);
    }
    rl.prompt();
  }
  rl.close();
}

async function main() {
  let parsed;
  try {
    parsed = parseCli(process.argv.slice(2));
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
  const { flags, positional } = parsed;
  if (flags.help || positional[0] === "help") {
    output.write(`${helpText()}\n`);
    return;
  }

  const head = positional[0] || "";
  const rest = COMMANDS.has(head) ? positional.slice(1) : positional;
  const command = COMMANDS.has(head) ? head : head || !input.isTTY ? "write" : "chat";

  try {
    if (command === "install") cmdInstall(flags);
    else if (command === "uninstall") cmdUninstall(flags);
    else if (command === "login") await cmdLogin(flags, rest);
    else if (command === "logout") await cmdLogout();
    else if (command === "whoami") await cmdWhoami(flags);
    else if (command === "status") await cmdStatus(flags);
    else if (command === "ls") await cmdLs(flags);
    else if (command === "read") await cmdRead(flags, rest);
    else if (command === "create" || command === "new") await cmdCreate(flags, rest);
    else if (command === "update") await cmdUpdate(flags, rest);
    else if (command === "edit") await cmdEdit(flags, rest);
    else if (command === "mcp") await cmdMcp(flags, rest);
    else if (command === "write") await cmdWrite(flags, rest);
    else if (command === "ask") await cmdAsk(flags, rest);
    else if (command === "chat") await cmdChat(flags);
    else fail(`未知命令 ${command}`);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

await main();

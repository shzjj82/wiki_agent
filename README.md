# wiki-agent

本地优先的知识库编辑器。桌面端（macOS、Windows）和网页版是同一套功能。没登录时页面写在本机，登录后再同步。

网页版：<https://wiki.championsea.online>

---

## 功能

### 块编辑

标题、列表、待办、引用、代码、表格、图片和子页面都是块，拖动手柄调整顺序。代码块不限高度，并按语言高亮；拖动手柄停在卡片左上角。

### 页面树

侧栏分成个人文章和团队。有收藏，或发出过分享，对应分区才出现；没有就不占位置。可以搜索，也可以把页面拖到别的层级。正文里的子页面是页面链接，点进去才打开那一页。

### 待办与通知

待办可以设起止日期，完成后划线，也能切到甘特图。通知在侧栏右下角，点用户名打开设置。

### AI 助手

选中文字后提问，回答可以直接插入正文。也可以打开知识库，对着已有页面连续对话。

### 导入与导出

Word 和 Excel 可以覆盖当前页、插到开头，或接在末尾。Markdown 会转成新页面。页面可以导出 PDF 和 Word。

### 分享与收藏

分享出去的是只读页，有效期可选 1 天、7 天或 30 天。对方用浏览器打开，不需要安装客户端。登录后可以收藏别人分享的文章，自己的文章不能收藏。没有收藏时，侧栏不显示收藏栏。分享页顶栏和登录、收藏同一行，可以下载最新版。

### 同步与团队

未登录只写本机。登录后在设备之间同步。团队页面按角色一起编辑，使用者只能查看。

团队详情、邀请链接、成员列表和移动端侧边栏菜单的说明在 [docs/next-iteration.md](docs/next-iteration.md)。

---

## 本地开发

需要 Node ≥ 20、pnpm 9.12.2。

```bash
pnpm install
pnpm dev:editor
```

编辑器开发地址：<http://127.0.0.1:5174>。桌面端开发用 `pnpm desktop`。

发版：

```bash
pnpm ed release x.y.z   # 改版本号、打 tag、推送。CI 打包安装包、上传 OSS、部署网页
pnpm ed ship            # 本机收尾：安装包传到 OSS，并部署网页
pnpm ed deploy          # 只部署网页
```

打了 tag 之后，GitHub Actions 会在安装包上传 OSS 之后自动部署网页。本机的 `pnpm ed ship` / `pnpm ed deploy` 仍然可用。GitHub 上要填的 Secrets 和 Variables 见下一节。

`pnpm ed` 还可以查看状态、只部署网页、列出 OSS 上的版本。业务接口在 NestJS 的 wiki 服务，编辑器只请求 `/wiki/*`。

命令行写作（类似 Cursor CLI，登录态写在本机 `~/.wiki-agent/session.json`，不占用浏览器缓存）。桌面端自带 `wiki-agent` 命令，安装或首次打开桌面端时会注册成全局命令，并使用桌面端自带的运行时。之后直接在终端运行，不需要打开编辑器：

```bash
./apps/editor/scripts/wiki.mjs install   # 开发时从仓库安装全局命令
wiki-agent login                        # 登录
wiki-agent                              # 进入交互写作
wiki-agent create --file notes.md       # 用 Markdown 新建文章
wiki-agent update <id> --file notes.md  # 用 Markdown 替换文章内容
wiki-agent edit <id>                    # 在终端编辑器里修改文章
wiki-agent write "写一篇周报"            # 让 AI 写作，流式输出到终端
wiki-agent ask "登录接口是哪个"          # 问知识库
wiki-agent ls                           # 列出文章
wiki-agent mcp config                   # 打印 MCP 客户端配置
wiki-agent logout                       # 退出
```

写作可以加 `--save` 存进知识库，`--page <id>` 带上某篇文章，`--out draft.md` 写到文件。桌面端附带的命令默认使用桌面端的网关，从仓库安装的命令默认读仓库 `.env` 的 `GATEWAY_BASE_URL`，都可用 `WIKI_GATEWAY` 或 `--gateway` 覆盖。`wiki-agent uninstall` 移除全局命令，`wiki-agent help` 列出全部命令。

### MCP

AI 客户端可以通过 MCP 直接读写文章。桌面端优先用 stdio，由客户端拉起本机进程，登录态继续用 `wiki-agent login` 写下的会话。网页或只接受 URL 的客户端改用远程 HTTP：`https://wiki.championsea.online/mcp`，请求头带 `Authorization: Bearer <访问令牌>`。点账号菜单里的 MCP，会弹出配置引导。打开 `/app/mcp` 也会弹出同一份引导。手机上暂不支持配置。

stdio 先登录，再生成配置：

```bash
wiki-agent login
wiki-agent mcp config
```

`mcp config` 会打印当前机器上的绝对启动命令，图形客户端通常读不到终端里的 `PATH`，不要手写成 `wiki-agent mcp`。开发时也可以用仓库脚本：

```bash
node apps/editor/scripts/wiki.mjs mcp config
```

输出形如：

```json
{
  "mcpServers": {
    "wiki-agent": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/wiki-cli", "mcp"]
    }
  }
}
```

把其中的 `command` 和 `args` 填进客户端。需要改网关时，在 `args` 末尾加上 `--gateway` 和地址，或先运行 `wiki-agent mcp config --gateway <地址>`。

可用工具：

| 工具 | 作用 |
|------|------|
| `search_articles` | 按标题和正文检索已有文章，返回命中片段 |
| `list_articles` | 列出文章，可按标题筛选，也可只列某一页的直接子页面 |
| `read_article` | 按 Markdown 读取一篇文章，并返回父页面和子页面 |
| `create_article` | 用 Markdown 新建文章。传入 `parent_id` 时会挂到该页下面，并在父页加上子页面链接 |
| `append_article` | 把 Markdown 追加到已有文章末尾 |
| `update_article` | 用 Markdown 替换整篇内容，子页面链接会保留。原文含附件、待办等无法用 Markdown 保留的块时，需要 `force` |
| `sync_subpages` | 把目录里的子页面补进这篇文章的正文 |

Markdown 支持标题、列表、表格、引用、代码块、图片和 `<details>` 折叠块。单独一行的 `[标题](wiki:文章id)` 表示子页面链接。可以这样用：

- 检索文章里关于登录接口的内容
- 列出我的 wiki 文章
- 读取「发布步骤」并总结
- 用下面的 Markdown 新建一篇文章
- 在「发布步骤」下面新建一篇子页面
- 把这段补充追加到某篇文章

#### Cursor

把 `wiki-agent mcp config` 的输出合并进配置文件。已有其他服务器时，只追加 `wiki-agent` 这一项，不要整文件覆盖。

| 范围 | 文件 |
|------|------|
| 所有项目 | `~/.cursor/mcp.json` |
| 当前项目 | `.cursor/mcp.json` |

保存后在 Customize 的 MCPs 里确认 `wiki-agent` 已连接。项目级配置首次加载需要批准。之后直接在对话里让它列文章、读文章或保存 Markdown。

#### Codex

Codex CLI、IDE 扩展和 ChatGPT 桌面端共用 `~/.codex/config.toml`。把 `mcp config` 里的命令填进去：

```bash
codex mcp add wiki-agent -- /absolute/path/to/node /absolute/path/to/wiki-cli mcp
```

也可以手写：

```toml
[mcp_servers.wiki-agent]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/wiki-cli", "mcp"]
```

Windows 路径在 TOML 里写成 `C:\\Users\\...`。ChatGPT 桌面端也可以打开 Settings → MCP servers → Add server，类型选 STDIO 或 Streamable HTTP。加好后运行 `codex mcp list`，或在会话里输入 `/mcp`。ChatGPT 网页版不读这份本地配置。

#### WorkBuddy

桌面端用户级配置在 `~/.workbuddy/mcp.json`，Windows 在 `%USERPROFILE%\.workbuddy\mcp.json`。也可以打开左侧的专家·技能·连接器，进入连接器，点右上角自定义连接器，再点配置 MCP。把 `mcp config` 的 JSON 合并进去并保存，然后对该服务器点信任。新开一个会话，让它列出 wiki-agent 的工具。

WorkBuddy 代码助手如果读的是 `~/.codebuddy/mcp.json`，同样合并这份 JSON。

#### 豆包

使用豆包工作客户端，并切到本地电脑。云电脑跑不了本机 MCP。

1. 打开 **插件·技能·伙伴**，在插件页点 **+**，选择 **新建自定义连接器**。
2. 传输类型选 **STDIO**。
3. 运行命令填 `mcp config` 里的 `command`，参数按顺序填 `args` 的每一项。
4. 保存。若提示运行失败，到连接器列表里重新启动。

之后在工作任务里指定这个插件，或直接说「把这篇 Markdown 存进 wiki-agent」。

#### DeepSeek

DeepSeek Harness 桌面端通过配置文件 `~/.dsh/profiles/desktop/cordis.patch.yml` 接入 MCP，Windows 上是 `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml`。**添加插件** 窗口只用来安装插件包，这里不需要填写。

1. 用本机 stdio 时，先运行 `wiki-agent login` 登录。
2. 打开 DeepSeek Harness 的设置，点顶部的 **打开配置文件**，也可以直接打开上面的路径。
3. 把下面的 YAML 追加到文件末尾，保留原有配置。如果文件里只有 `[]`，就用这段 YAML 替换 `[]`。
4. 保存后重启 DeepSeek Harness，新开一个会话让它列出 wiki 文章。工具名会以 `mcp__wiki-agent__` 开头。

本机 stdio 的 `command` 和 `args` 用 `mcp config` 的值：

```yaml
- insert:
    - id: mcp-wiki-agent
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: wiki-agent
        transport: stdio
        command: /absolute/path/to/node
        args: ['/absolute/path/to/wiki-cli', 'mcp']
```

远程 HTTP 改用下面这段，和 stdio 二选一：

```yaml
- insert:
    - id: mcp-wiki-agent
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: wiki-agent
        transport: streamable-http
        url: 'https://wiki.championsea.online/mcp'
        headers:
          Authorization: 'Bearer <访问令牌>'
```

#### 连不上时

- `wiki-agent help` 里没有 `mcp`：当前全局命令还是旧版，改用仓库脚本生成配置，或等带 MCP 的版本安装后再试。
- 提示还没有登录：先运行 `wiki-agent login`，再让客户端重连。
- 客户端找不到命令：改用 `mcp config` 打出的绝对路径，不要只写 `wiki-agent` 或 `node`。

### GitHub Actions 配置

打开仓库 **Settings → Secrets and variables → Actions**。

**Secrets**（加密，填完不可再查看明文）：

| 名称 | 填什么 |
|------|--------|
| `DEPLOY_SSH_KEY` | 用来登录部署机的 SSH **私钥全文**，含 `-----BEGIN ...-----` 和 `-----END ...-----`。建议单独生成一把，不要用自己日常那把。未配置时 CI 仍会打包和上传 OSS，但不会部署网页。 |
| `OSS_ACCESS_KEY_ID` | 阿里云 AccessKey ID，给安装包上传 OSS |
| `OSS_ACCESS_KEY_SECRET` | 阿里云 AccessKey Secret |
| `TAURI_SIGNING_PRIVATE_KEY` | 应用内更新私钥全文，对应本机 `apps/editor/src-tauri/.updater/wiki-agent.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | 更新私钥密码；生成时没设密码就留空、不要创建这条 |
| `APPLE_SIGNING_IDENTITY` 等 | 可选。macOS 签名公证用，不配就临时签名 |

生成部署密钥并写到服务器（本机执行一次）：

```bash
ssh-keygen -t ed25519 -C "github-actions-wiki-agent" -f ~/.ssh/wiki-agent-deploy -N ""
# 把公钥追加到服务器；端口、主机按实际改
ssh -p 1022 root@106.15.235.175 'mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys' < ~/.ssh/wiki-agent-deploy.pub
```

然后把 `~/.ssh/wiki-agent-deploy` 的全文贴进 Secret `DEPLOY_SSH_KEY`。

**Variables**（明文，可不填，不填就用括号里的默认值）：

| 名称 | 默认值 |
|------|--------|
| `DEPLOY_SSH_HOST` | `106.15.235.175` |
| `DEPLOY_SSH_USER` | `root` |
| `DEPLOY_SSH_PORT` | `1022` |
| `EDITOR_REMOTE_DIR` | `/opt/apps/editor` |
| `EDITOR_REMOTE_PORT` | `8082` |
| `OSS_REGION` | `oss-cn-shanghai` |
| `OSS_BUCKET` | `championsea` |
| `OSS_DOWNLOAD_PREFIX` | `wiki-agent` |
| `OSS_PUBLIC_BASE` | 空则用 `https://championsea.oss-cn-shanghai.aliyuncs.com` |

服务器安全组 / 防火墙需要允许 GitHub Actions 访问 SSH 端口（当前是 `1022`）。部署机上要已有 `node`、`pm2`。

---

## 仓库

| 路径 | 作用 |
|------|------|
| `apps/editor` | wiki-agent：网页、桌面端、下载页、`wiki-agent` 命令行 |
| `packages/shared` | 编辑器文档和 AI 消息的类型 |

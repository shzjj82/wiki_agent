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
wiki-agent write "写一篇周报"            # 流式输出到终端
wiki-agent ask "登录接口是哪个"          # 问知识库
wiki-agent ls                           # 列出文章
wiki-agent logout                       # 退出
```

写作可以加 `--save` 存进知识库，`--page <id>` 带上某篇文章，`--out draft.md` 写到文件。桌面端附带的命令默认使用桌面端的网关，从仓库安装的命令默认读仓库 `.env` 的 `GATEWAY_BASE_URL`，都可用 `WIKI_GATEWAY` 或 `--gateway` 覆盖。`wiki-agent uninstall` 移除全局命令，`wiki-agent help` 列出全部命令。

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

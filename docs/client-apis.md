# 客户端接口清单

只记录编辑器真正发出的请求，用来配置网关和权限。

- 浏览器、桌面端默认请求同源的 `/wiki/*`，由网页服务（`apps/editor/server/desktopServer.ts`）或 Vite 转发到 `GATEWAY_BASE_URL`。构建时配置了公网基地址的安装包直接请求网关。
- 请求头 `X-Biz-Code` 与 `X-App-Code` 都是 `wiki`。
- 登录、注册、刷新和公开分享页以外的请求都带用户 JWT。
- 收到 401 时，编辑器用 `refreshToken` 刷新一次并重发原请求；刷新被明确拒绝才退出登录。

路径以网关 `libs/gateway-contract/src/gateway-routes.ts` 为准。

## 账号

调用处：`store/remoteSession.ts`

| 方法 | 路径 | 用途 | 登录 |
| --- | --- | --- | --- |
| POST | `/wiki/auth/login` | 登录 | 否 |
| POST | `/wiki/auth/register` | 注册 | 否 |
| POST | `/wiki/auth/refresh` | access token 过期时续期，body 带 `refreshToken` | 刷新令牌 |
| POST | `/wiki/auth/logout` | 退出，作废 refresh token | 有登录态时带 JWT |
| POST | `/wiki/auth/change-password` | 修改密码，body `{ oldPassword, newPassword }` | 用户 JWT |

## 文档

调用处：`store/remoteDocuments.ts`

| 方法 | 路径 | 用途 | 登录 |
| --- | --- | --- | --- |
| GET | `/wiki/documents?scope=mine&tree=1` | 侧栏列表，包含可读团队的页面 | 用户 JWT |
| GET | `/wiki/documents/id/:id` | 打开页面、检索时补正文 | 用户 JWT |
| POST | `/wiki/documents` | 新建页面、把本地页推到远程 | 用户 JWT |
| PUT | `/wiki/documents/:id` | 保存正文 | 用户 JWT |
| PUT | `/wiki/documents/id/:id/parent` | 调整父页面，body `{ parentId }` | 用户 JWT |
| DELETE | `/wiki/documents/:id` | 删除页面 | 用户 JWT |

保存时的约定：

- 编辑器不发送 `visibility`，服务端保留原来的可见范围。私有页面下的子页移到根目录时变为私有。
- 知道团队归属时发送 `teamId`。子页的团队以父页面为准，移动页面时整棵子树跟随新的父页面。
- `PUT` 带 `baseUpdatedAt`，表示这次修改依据的服务端版本。服务端已有更新的版本时返回 HTTP 409、`message: "VERSION_CONFLICT"`，编辑器会取最新版合并后重试。不带这个字段的客户端不做版本检查。

## 页面分享

调用处：`store/shareStore.ts`。公开页是网页上的 `/s/:token`。业务说明见 `docs/nestjs-share-tasks.md`。

| 方法 | 路径 | 用途 | 登录 |
| --- | --- | --- | --- |
| POST | `/wiki/shares` | 点“生成链接”时提交，body `{ pageId, expiresIn, token }`。成功后才显示和复制地址。`expiresIn` 为 1 天、7 天或 30 天 | 用户 JWT |
| GET | `/wiki/shares?pageId=` | 当前页已发出的链接 | 用户 JWT |
| GET | `/wiki/shares/view/:token` | 公开只读页的快照 | 否，链接即凭证 |
| GET | `/wiki/shares/view/:token/favorite` | 是否已收藏 | 用户 JWT |
| POST | `/wiki/shares/view/:token/favorite` | 收藏 | 用户 JWT |
| DELETE | `/wiki/shares/view/:token/favorite` | 取消收藏 | 用户 JWT |
| GET | `/wiki/shares/favorites` | 收藏列表 | 用户 JWT |

快照包含生成链接时页面待办的文字和状态，之后的改动需要重新生成链接才会体现。

网关没有撤销分享的接口，链接在到期前一直有效。

## 团队

调用处：`store/teamStore.ts`

| 方法 | 路径 | 用途 | 登录 |
| --- | --- | --- | --- |
| GET | `/wiki/teams` | 团队列表 | 用户 JWT |
| POST | `/wiki/teams` | 创建团队 | 用户 JWT |
| GET | `/wiki/teams/by-code/:code` | 加入前预览团队 | 用户 JWT |
| POST | `/wiki/teams/join` | 用团队码加入 | 用户 JWT |
| GET | `/wiki/teams/:id` | 团队详情和成员 | 用户 JWT |
| PATCH | `/wiki/teams/:id` | 修改名称和详情 | 用户 JWT |
| POST | `/wiki/teams/:id/code` | 更换团队码 | 用户 JWT |
| POST | `/wiki/teams/:id/leave` | 退出团队 | 用户 JWT |
| POST | `/wiki/teams/:id/dissolve` | 解散团队 | 用户 JWT |
| PATCH | `/wiki/teams/:id/members/:accountId` | 修改成员角色，body `{ role }` | 用户 JWT |

邀请链接是编辑器自己的 `/app/join/:code`，打开后走加入接口。

## 待办与通知

调用处：`store/notifyStore.ts`、`store/notifySocket.ts`

| 方法 | 路径 | 用途 | 登录 |
| --- | --- | --- | --- |
| GET | `/wiki/todos?status=pending,in_progress&page=&pageSize=100` | 未完成列表，超过 100 条时逐页取完 | 用户 JWT |
| GET | `/wiki/todos?pageId=&status=pending,in_progress,done,cancelled&page=&pageSize=100` | 页面待办块的四态任务，逐页取完 | 用户 JWT |
| GET | `/wiki/todos/:id` | 待办详情 | 用户 JWT |
| POST | `/wiki/todos` | 新建 | 用户 JWT |
| PATCH | `/wiki/todos/:id` | 更新 | 用户 JWT |
| DELETE | `/wiki/todos/:id` | 删除 | 用户 JWT |
| POST | `/wiki/todos/:id/page` | 绑定页面 | 用户 JWT |
| POST | `/wiki/todos/:id/start`、`/done`、`/cancel`、`/reopen` | 切换状态 | 用户 JWT |
| GET | `/wiki/notifications/unread-count` | 未读数量 | 用户 JWT |
| GET | `/wiki/notifications?unread=&page=&pageSize=20` | 未读或已读列表，点“加载更多”取下一页 | 用户 JWT |
| POST | `/wiki/notifications/:id/read` | 单条已读 | 用户 JWT |
| POST | `/wiki/notifications/read-all` | 全部已读 | 用户 JWT |
| WebSocket | `/wiki/notifications/socket?token=` | 登录后订阅，断线重连 | query 里的用户 JWT |

WebSocket 先连同源地址，连不上再直连公网网关。同源可用需要最外层反代放行 `Upgrade`。

## 文件与用量

| 方法 | 路径 | 用途 | 登录 |
| --- | --- | --- | --- |
| POST | `/wiki/upload` | `store/fileStore.ts` 上传附件、图片。`multipart`，字段 `file` 和 `prefix` | 用户 JWT |
| GET | `/wiki/usage?period=&files=0` | `store/usageStore.ts` 用量合计。`period` 为 `month`、`quarter` 或 `year`，只统计 token | 用户 JWT |
| GET | `/wiki/usage?period=&page=&pageSize=20` | 文件明细，是当前还留在云端的累计，与 `period` 无关 | 用户 JWT |

## 智能体

调用处：`lib/ai/client.ts`、`lib/document/aiMerge.ts`

| 方法 | 路径 | 用途 | 登录 |
| --- | --- | --- | --- |
| GET | `/wiki/agents/chat/status` | 写作和知识库是否可用 | 用户 JWT |
| POST | `/wiki/agents/chat` | 写作和知识库问答，流式返回。知识库在非待办问题时传 `rag: true` | 用户 JWT |
| GET | `/wiki/agents/conversations?page=1&pageSize=50` | 历史对话 | 用户 JWT |
| GET、DELETE | `/wiki/agents/conversations/:id` | 读取、删除一段对话 | 用户 JWT |
| POST | `/wiki/agents/ocr` | 识别图片文字 | 用户 JWT |
| POST | `/wiki/agents/merge` | 合并冲突。由网页服务自己处理（`apps/editor/server/mergeConflict.ts`），再调用网关的聊天接口 | 用户 JWT |

流式回答期间，智能体服务每 15 秒发送一行 `: ping` 注释保持连接。网页服务的转发空闲上限是 5 分钟，最外层反代的读超时也要不短于这个值。

## 页面地址

最外层反代（如 OpenResty）需要把下面这些地址交给网页服务：

- `/wiki/*`：转发接口，并放行 WebSocket `Upgrade`。
- `/app`、`/app/*`、`/login`、`/s/*`：返回编辑器页面，刷新深层地址也一样。
- 浏览器直接打开的其他页面地址同样返回编辑器，由前端跳到 `/app`；缺失的静态文件保持 404。

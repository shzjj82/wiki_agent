# 客户端接口清单

只记录编辑器真正发出的请求，用来做权限控制。编辑器直连网关 `GATEWAY_BASE_URL`，请求头 `X-Biz-Code` 与 `X-App-Code` 都是 `wiki`。

编辑器除登录、注册外都带用户 JWT。

## 编辑器（apps/editor）

### 账号

| 方法 | 路径 | 调用处 | 登录 |
| --- | --- | --- | --- |
| POST | `/auth/login` | `remoteStore.ts` 登录 | 否 |
| POST | `/auth/register` | `remoteStore.ts` 注册 | 否 |
| POST | `/auth/refresh` | `remoteStore.ts` access token 过期时，body 带 `refreshToken` | 刷新令牌，不带 access JWT |
| POST | `/auth/logout` | `remoteStore.ts` 退出，作废 refresh token | 有登录态时带 JWT |
| POST | `/auth/change-password` | `remoteStore.ts` 修改密码，body `{ oldPassword, newPassword }` | 用户 JWT |

### 文档

| 方法 | 路径 | 调用处 | 登录 |
| --- | --- | --- | --- |
| GET | `/docs/documents?scope=mine&tree=1` | `remoteStore.ts` 侧栏列表、同步时对照本地 id | 用户 JWT |
| GET | `/docs/documents/id/:id` | `remoteStore.ts` 打开页面；`search.ts` 检索时补正文 | 用户 JWT |
| POST | `/docs/documents` | `remoteStore.ts` 新建页面、把本地页推到远程 | 用户 JWT |
| PUT | `/docs/documents/:id` | `remoteStore.ts` 保存正文 | 用户 JWT |
| PUT | `/docs/documents/id/:id/parent` | `remoteStore.ts` 调整父页面，body `{ parentId }` | 用户 JWT |
| DELETE | `/docs/documents/:id` | `remoteStore.ts` 删除页面 | 用户 JWT |

### 页面分享

这些请求由编辑器转发给 NestJS（`/wiki` 代理），业务在 NestJS 实现，见 `docs/nestjs-share-tasks.md`。编辑器不保存分享。公开页是已部署网页上的 `/s/:token`，页面再向 NestJS 取快照。

| 方法 | 路径 | 调用处 | 登录 |
| --- | --- | --- | --- |
| POST | `/wiki/shares` | `shareStore.ts` 点分享时提交。body `{ pageId, expiresIn, token }`。弹窗打开时编辑器已生成 `token` 并显示地址，此时不请求。`expiresIn` 只为 1 天、7 天或 30 天，没有永久。切换有效期会换新 token。点分享才提交并复制。每一页仍是自己的正文，子页面单独保存 | 用户 JWT |
| GET | `/wiki/shares?pageId=` | `shareStore.ts` 当前页已发出的链接。日期只显示到天，并带分享人 | 用户 JWT |
| GET | `/wiki/shares/view/:token` | 公开只读页。返回标题、正文、`children`、`sharedBy`，日期只显示到天。链接发出后不能撤回 | 否。链接即凭证 |

### 团队

| 方法 | 路径 | 调用处 | 登录 |
| --- | --- | --- | --- |
| GET | `/teams` | `teamStore.ts` 团队列表 | 用户 JWT |
| POST | `/teams` | `teamStore.ts` 创建团队，body `{ name }` | 用户 JWT |
| POST | `/teams/:code/join` | `teamStore.ts` 用团队码加入 | 用户 JWT |
| POST | `/teams/:id/leave` | `teamStore.ts` 退出团队 | 用户 JWT |
| GET | `/teams/:id` | `teamStore.ts` 团队详情和成员 | 用户 JWT |
| PATCH | `/teams/:id/members/:accountId` | `teamStore.ts` 修改成员角色，body `{ role }` | 用户 JWT |
| PATCH | `/wiki/teams/:id` | `teamStore.ts` 拥有者修改名称和详情，body `{ name, description }`。邀请链接是编辑器自己的 `/app/join/:code`，打开后仍走加入接口，不另签凭证 | 用户 JWT |

### 待办与通知

| 方法 | 路径 | 调用处 | 登录 |
| --- | --- | --- | --- |
| GET | `/todos/open-count` | `notifyStore.ts` 未完成数量 | 用户 JWT |
| GET | `/todos?status=open&page=1&pageSize=30` | `notifyStore.ts` 未完成列表 | 用户 JWT |
| POST | `/todos` | `notifyStore.ts`、待办块同步新建 | 用户 JWT |
| PATCH | `/todos/:id` | `notifyStore.ts`、待办块同步更新 | 用户 JWT |
| POST | `/todos/:id/done` | `notifyStore.ts` 标为完成 | 用户 JWT |
| GET | `/notifications/unread-count` | `notifyStore.ts` 未读数量 | 用户 JWT |
| GET | `/notifications?unread=1&page=1&pageSize=20` | `notifyStore.ts` 未读列表 | 用户 JWT |
| POST | `/notifications/:id/read` | `notifyStore.ts` 单条已读 | 用户 JWT |
| POST | `/notifications/read-all` | `notifyStore.ts` 全部已读 | 用户 JWT |
| WebSocket | `/notifications/socket?token=:jwt&bizCode=wiki` | `notifySocket.ts` 登录后订阅，断线重连 | query 里的用户 JWT |

### 文件

| 方法 | 路径 | 调用处 | 登录 |
| --- | --- | --- | --- |
| POST | `/wiki/upload` | `fileStore.ts` 附件、图片。`multipart`，字段 `file` 和 `prefix`。成功后服务端按登录账号记下文件 | 用户 JWT |

### 用量

| 方法 | 路径 | 调用处 | 登录 |
| --- | --- | --- | --- |
| GET | `/wiki/usage?period=month\|quarter\|year` | 设置里的用量。`period` 只统计 token。`storage` 是当前累计。`files=0` 不带文件列表；`page` 与 `pageSize` 分页返回文件，每条带 `url` | 用户 JWT |

### 智能体

| 方法 | 路径 | 调用处 | 登录 |
| --- | --- | --- | --- |
| GET | `/agents/chat/status` | `lib/ai/client.ts` 写作和问知识库入口是否可用 | 用户 JWT |
| POST | `/agents/chat` | 聚光灯写作（`useSpotlightChat.ts`）不传 `rag`。问知识库（`wiki-chat`）在非待办问题时传 `rag: true` | 用户 JWT |

问知识库带 `rag: true` 时，网关内部再调 `POST /agents/rag/search`。编辑器自己不请求这个地址。这条能力要同时开通 `agents.chat` 和 `agents.rag`。待办类问题会关掉 `rag`，只根据本机页面回答。

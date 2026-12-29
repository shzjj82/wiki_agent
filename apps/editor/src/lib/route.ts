export function appHomePath(): string {
  return "/app";
}

/** 去登录页，并记住登录后要回到的地址。 */
export function loginPath(redirect = `${window.location.pathname}${window.location.search}`): string {
  return `/login?redirect=${encodeURIComponent(safeRedirect(redirect))}`;
}

/** 只接受站内路径，避免 `?redirect=//evil.com` 之类把人带到别的站。 */
export function safeRedirect(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/login")) {
    return appHomePath();
  }
  return value;
}

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value).trim();
  } catch {
    return "";
  }
}

/** `/app/` 后面的各段。不在 `/app` 下时为空。 */
function appSegments(pathname: string): string[] {
  const path = pathname.replace(/\/+$/, "");
  return path.startsWith("/app/") ? path.slice("/app/".length).split("/") : [];
}

/** `join`、`team`、`mcp` 是固定前缀，不会是文档 id。 */
const RESERVED = new Set(["join", "team", "mcp"]);

/** 当前文档在地址里：`/app/:pageId`，只认第一段。刷新后按这个地址打开对应页面。 */
export function readAppLocation(href = typeof window === "undefined" ? "http://localhost/app" : window.location.href): {
  pageId: string | null;
} {
  const first = decodeSegment(appSegments(new URL(href, "http://localhost").pathname)[0] ?? "");
  return { pageId: first && !RESERVED.has(first) ? first : null };
}

/** `/app/team/:teamId`：还没有文章的团队。单独占一个地址，后退和刷新都回得来。 */
export function teamIdFromPath(pathname = window.location.pathname): string | null {
  const parts = appSegments(pathname);
  return parts.length === 2 && parts[0] === "team" ? decodeSegment(parts[1]) || null : null;
}

export function appTeamPath(teamId: string): string {
  return `/app/team/${encodeURIComponent(teamId)}`;
}

/** `/app/mcp`：打开 MCP 引导弹窗。单独占一个地址，不跟文档 id 抢。 */
export function appMcpPath(): string {
  return "/app/mcp";
}

export function isMcpPath(pathname = window.location.pathname): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/app/mcp";
}

/** `/app/join/:code`：邀请链接。打开后用团队码加入，不另签凭证。 */
export function joinCodeFromPath(pathname = window.location.pathname): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  const match = path.match(/^\/app\/join\/([^/]+)$/i);
  if (!match) {
    return null;
  }
  return decodeSegment(match[1]) || null;
}

export function appPagePath(pageId: string | null): string {
  const id = pageId?.trim();
  return id ? `/app/${encodeURIComponent(id)}` : "/app";
}

/**
 * 地址指向一篇不存在的文档时，返回实际打开的页面路径；文档存在但后面多了几段时，返回去掉多余段的路径。
 * 文档还在列表里（正在切换）、邀请链接、团队地址、以及地址已经一致时，返回 null。
 */
export function correctedAppPath(
  pathname: string,
  openedPageId: string | null,
  knownIds: ReadonlySet<string>,
): string | null {
  if (joinCodeFromPath(pathname)) {
    return null;
  }
  const requested = readAppLocation(`http://local${pathname}`).pageId;
  if (!requested) {
    return null;
  }
  const known = knownIds.has(requested);
  if (known && appSegments(pathname).length === 1) {
    return null;
  }
  const wanted = appPagePath(known ? requested : openedPageId);
  const current = pathname.replace(/\/+$/, "") || "/";
  return current === wanted ? null : wanted;
}

type AppNavigator = (to: string, replace: boolean) => void;

let appNavigator: AppNavigator | null = null;

/** 路由创建后登记导航函数，地址变化要经过路由，`useLocation` 才能读到。 */
export function bindAppNavigator(navigate: AppNavigator | null): void {
  appNavigator = navigate;
}

/** 把当前文档写进地址，刷新后仍打开这一页。 */
export function writeAppLocation(pageId: string | null, mode: "push" | "replace" = "replace"): void {
  const next = appPagePath(pageId);
  const current = `${window.location.pathname.replace(/\/+$/, "") || "/"}${window.location.search}`;
  if (current === next) {
    return;
  }
  if (appNavigator) {
    appNavigator(next, mode === "replace");
    return;
  }
  const update = mode === "push" ? window.history.pushState : window.history.replaceState;
  update.call(window.history, null, "", next);
}

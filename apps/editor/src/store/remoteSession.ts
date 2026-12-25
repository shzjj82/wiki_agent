import { t } from "@/i18n";
import { isDesktopShell } from "@/lib/desktop";

type Envelope<T> = {
  success?: boolean;
  message?: string;
  code?: string | number;
  data?: T;
};

export type RemoteSession = {
  baseUrl: string;
  token: string;
  username: string;
  /** 登录用户的账号 id。权限和作者判断用它，不用 user.id */
  accountId?: string;
  refreshToken?: string;
  /** access token 到期时间（毫秒时间戳） */
  expiresAt?: number;
};

/**
 * 浏览器侧网关基址：默认空串＝同源（由 Vite / 桌面服务代理到 Nest，避免 CORS）。
 * 仅当显式设置 VITE_GATEWAY_PUBLIC_BASE 时才直连。
 */
export const GATEWAY_BASE_URL = (
  (import.meta.env.VITE_GATEWAY_BASE_URL as string | undefined) || ""
).replace(/\/$/, "");

/**
 * Editor 只走 /wiki/*。网关会给这些路由注入 bizCode=wiki，前端不必再带 X-Biz-Code。
 * 文档上的 appCode 仍用来丢掉不属于 wiki 的行。
 */
export const WIKI_APP_CODE = "wiki";

const SESSION_KEY = "editor:remote-session";
const EXPIRY_SKEW_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;

function isTimeoutError(err: unknown): boolean {
  return err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
}

async function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (err) {
    if (isTimeoutError(err)) {
      throw new Error(t("common.requestTimeout"), { cause: err });
    }
    throw err;
  }
}

type SessionListener = (session: RemoteSession | null) => void;
const sessionListeners = new Set<SessionListener>();

export function subscribeSession(listener: SessionListener): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

function emitSession(session: RemoteSession | null): void {
  for (const listener of sessionListeners) {
    listener(session);
  }
}

export function wikiHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    Accept: "application/json",
    "X-App-Code": WIKI_APP_CODE,
    ...extra,
  };
}

/** 拼网关路径；基址为空时走当前源（/auth、/wiki…） */
export function gatewayUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (!GATEWAY_BASE_URL) {
    return normalized;
  }
  return `${GATEWAY_BASE_URL}${normalized}`;
}

function readRawSession(): RemoteSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY) ?? sessionStorage.getItem(SESSION_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as RemoteSession;
    if (!parsed.token && !parsed.refreshToken) {
      return null;
    }
    if (!localStorage.getItem(SESSION_KEY)) {
      localStorage.setItem(SESSION_KEY, raw);
      sessionStorage.removeItem(SESSION_KEY);
    }
    return { ...parsed, baseUrl: GATEWAY_BASE_URL };
  } catch {
    return null;
  }
}

export function loadSession(): RemoteSession | null {
  return readRawSession();
}

/** 网页缓存空了的时候，用本机文件里的登录态补回来。已有登录则不覆盖。 */
export function applyPersistedSession(raw: string | null): boolean {
  if (!raw || localStorage.getItem(SESSION_KEY)) {
    return false;
  }
  try {
    const parsed = JSON.parse(raw) as RemoteSession;
    if (!parsed?.token && !parsed?.refreshToken) {
      return false;
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify(storedSession(parsed)));
    return true;
  } catch {
    return false;
  }
}

function persistSessionFile(raw: string | null): void {
  if (!isDesktopShell()) {
    return;
  }
  void import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke("save_persisted_session", { raw }))
    .catch(() => undefined);
}

/** 打开窗口前先把本机登录文件放回网页缓存。桌面壳以外直接跳过。 */
export async function restorePersistedSession(): Promise<void> {
  if (!isDesktopShell()) {
    return;
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const raw = await invoke<string | null>("load_persisted_session");
    if (!applyPersistedSession(raw)) {
      const existing = localStorage.getItem(SESSION_KEY);
      if (existing) {
        persistSessionFile(existing);
      }
    }
  } catch {
    // 壳还没把命令准备好时，继续用网页里已经有的登录态
  }
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  persistSessionFile(null);
  emitSession(null);
}

function storedSession(session: RemoteSession): RemoteSession {
  return {
    baseUrl: GATEWAY_BASE_URL,
    token: session.token,
    username: session.username,
    accountId: session.accountId,
    refreshToken: session.refreshToken,
    expiresAt: session.expiresAt,
  };
}

function saveSession(session: RemoteSession): void {
  const raw = JSON.stringify(storedSession(session));
  localStorage.setItem(SESSION_KEY, raw);
  sessionStorage.removeItem(SESSION_KEY);
  persistSessionFile(raw);
}

function accessStillValid(session: RemoteSession): boolean {
  if (!session.token) {
    return false;
  }
  if (!session.expiresAt) {
    return true;
  }
  return session.expiresAt - EXPIRY_SKEW_MS > Date.now();
}

type AuthPayload = {
  token?: string;
  refreshToken?: string;
  expiresIn?: number;
  user?: { username?: string; accountId?: string; id?: string };
};

function sessionFromAuth(data: AuthPayload, fallbackUsername: string, previousAccountId?: string): RemoteSession {
  const token = data.token?.trim() ?? "";
  if (!token) {
    throw new Error(t("common.loginFailed"));
  }
  const expiresIn = Number(data.expiresIn);
  const accountId = data.user?.accountId?.trim() || previousAccountId;
  return {
    baseUrl: GATEWAY_BASE_URL,
    token,
    username: data.user?.username || fallbackUsername,
    accountId: accountId || undefined,
    refreshToken: data.refreshToken?.trim() || undefined,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : undefined,
  };
}

let refreshInflight: Promise<RemoteSession | null> | null = null;

/** 用 refresh_token 换新的 access token；失败则清掉登录态 */
export function refreshSession(): Promise<RemoteSession | null> {
  if (refreshInflight) {
    return refreshInflight;
  }
  refreshInflight = (async () => {
    const current = readRawSession();
    if (!current?.refreshToken) {
      return current?.token ? current : null;
    }
    const response = await fetchWithTimeout(gatewayUrl("/wiki/auth/refresh"), {
      method: "POST",
      headers: wikiHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
    const json = (await response.json().catch(() => null)) as Envelope<AuthPayload> | null;
    if (!response.ok || !json?.success || !json.data?.token) {
      clearSession();
      return null;
    }
    const next = sessionFromAuth(json.data, current.username, current.accountId);
    if (!next.refreshToken) {
      next.refreshToken = current.refreshToken;
    }
    saveSession(next);
    return next;
  })().finally(() => {
    refreshInflight = null;
  });
  return refreshInflight;
}

/** 保证 session 上的 access token 还有效；过期则用 refresh_token 轮换并写回同一对象 */
export async function prepareSession(session: RemoteSession): Promise<RemoteSession | null> {
  if (accessStillValid(session)) {
    return session;
  }
  const next = await refreshSession();
  if (!next) {
    return null;
  }
  session.token = next.token;
  session.refreshToken = next.refreshToken;
  session.expiresAt = next.expiresAt;
  return session;
}

export async function request<T>(
  session: RemoteSession,
  method: string,
  path: string,
  body?: unknown,
  retried = false,
): Promise<T> {
  const ready = await prepareSession(session);
  if (!ready?.token) {
    throw new Error("UNAUTHORIZED");
  }
  const url = new URL(gatewayUrl(path), typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1");
  const response = await fetchWithTimeout(url, {
    method,
    headers: wikiHeaders({
      "Content-Type": "application/json",
      Authorization: `Bearer ${ready.token}`,
    }),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401 && !retried && ready.refreshToken) {
    ready.expiresAt = 0;
    const next = await refreshSession();
    if (next) {
      ready.token = next.token;
      ready.refreshToken = next.refreshToken;
      ready.expiresAt = next.expiresAt;
      return request(ready, method, path, body, true);
    }
  }
  const json = (await response.json().catch(() => null)) as Envelope<T> | null;
  if (!json?.success) {
    throw new Error(json?.message || t("common.requestFailed", { status: response.status }));
  }
  return json.data as T;
}

/** 智能体 JSON 接口沿用原来的请求头和信封判断，不走页面域 request() 的 401 重试。 */
export async function requestAgentsJson<T>(path: string, token: string, init?: RequestInit): Promise<{ response: Response; json: Envelope<T> | null; text: string }> {
  const response = await fetch(gatewayUrl(path), {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await response.text().catch(() => "");
  if (!text) {
    return { response, json: null, text };
  }
  try {
    return { response, json: JSON.parse(text) as Envelope<T>, text };
  } catch {
    return { response, json: null, text };
  }
}

export async function requestAgentsStream(path: string, token: string, init?: RequestInit): Promise<Response> {
  return fetch(gatewayUrl(path), {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "text/event-stream",
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
}

async function authRemote(
  path: "/wiki/auth/login" | "/wiki/auth/register",
  body: { username: string; password: string; nickname?: string },
  fallback: string,
): Promise<RemoteSession> {
  const response = await fetch(gatewayUrl(path), {
    method: "POST",
    headers: wikiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => null)) as Envelope<AuthPayload> | null;
  if (!json?.success || !json.data?.token) {
    throw new Error(json?.message || fallback);
  }
  const session = sessionFromAuth(json.data, body.username);
  saveSession(session);
  return session;
}

/** 退出时通知网关作废 refresh_token，本地登录态总会清掉 */
export async function logoutRemote(session: RemoteSession | null): Promise<void> {
  const refreshToken = session?.refreshToken;
  const token = session?.token;
  clearSession();
  if (!refreshToken && !token) {
    return;
  }
  try {
    await fetch(gatewayUrl("/wiki/auth/logout"), {
      method: "POST",
      headers: wikiHeaders({
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      }),
      body: JSON.stringify({
        ...(refreshToken ? { refreshToken } : {}),
      }),
    });
  } catch {
    // 本地已退出
  }
}

export function loginRemote(username: string, password: string): Promise<RemoteSession> {
  return authRemote("/wiki/auth/login", { username, password }, t("common.loginFailed"));
}

export function registerRemote(username: string, password: string, nickname?: string): Promise<RemoteSession> {
  return authRemote("/wiki/auth/register", { username, password, nickname }, t("common.signUpFailed"));
}

/** POST /wiki/auth/change-password，body 为 { oldPassword, newPassword } */
export async function changePasswordRemote(session: RemoteSession, oldPassword: string, newPassword: string): Promise<void> {
  const ready = await prepareSession(session);
  if (!ready?.token) {
    throw new Error("UNAUTHORIZED");
  }
  const response = await fetch(gatewayUrl("/wiki/auth/change-password"), {
    method: "POST",
    headers: wikiHeaders({
      "Content-Type": "application/json",
      Authorization: `Bearer ${ready.token}`,
    }),
    body: JSON.stringify({ oldPassword, newPassword }),
  });
  const json = (await response.json().catch(() => null)) as Envelope<unknown> | null;
  if (!json?.success) {
    throw new Error(json?.message || (response.status === 404 ? t("store.changePasswordUnsupported") : t("common.failedToChangePassword")));
  }
}

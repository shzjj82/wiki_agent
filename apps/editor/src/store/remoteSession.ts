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

export async function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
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

function sameAccount(a: RemoteSession | null, b: RemoteSession | null): boolean {
  if (!a || !b) {
    return a === b;
  }
  return a.accountId && b.accountId ? a.accountId === b.accountId : a.username === b.username;
}

function parseSession(raw: string | null): RemoteSession | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as RemoteSession;
    return parsed.token || parsed.refreshToken ? { ...parsed, baseUrl: GATEWAY_BASE_URL } : null;
  } catch {
    return null;
  }
}

/** 别的标签页登录、换号或退出时，这一页跟着切。只是续期（账号没变）时不打扰界面。 */
export function onSessionStorage(event: Pick<StorageEvent, "key" | "oldValue" | "newValue">): void {
  // key 为 null 表示整个 localStorage 被清空
  if (event.key !== null && event.key !== SESSION_KEY) {
    return;
  }
  const next = event.key === null ? null : parseSession(event.newValue);
  if (event.key !== null && sameAccount(parseSession(event.oldValue), next)) {
    return;
  }
  emitSession(next);
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", onSessionStorage);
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
    const parsed = parseSession(raw);
    if (!raw || !parsed) {
      return null;
    }
    if (!localStorage.getItem(SESSION_KEY)) {
      localStorage.setItem(SESSION_KEY, raw);
      sessionStorage.removeItem(SESSION_KEY);
    }
    return parsed;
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

/** 网关明确说 refresh_token 无效。502、超时、网关返回的 HTML 都不算。 */
function refreshRejected(response: Response, json: Envelope<AuthPayload> | null): boolean {
  if (!json) {
    return false;
  }
  if (response.ok) {
    return json.success === false;
  }
  return response.status === 400 || response.status === 401 || response.status === 403;
}

/**
 * 用 refresh_token 换新的 access token。
 * 只有网关明确拒绝时才退出登录并返回 null；网络或网关故障会抛错，登录态保留。
 */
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
    // 等待期间这个或别的标签页可能已经续期、换号或退出，以存着的为准
    const stored = readRawSession();
    if (stored?.refreshToken !== current.refreshToken) {
      return stored;
    }
    if (refreshRejected(response, json)) {
      clearSession();
      return null;
    }
    if (!response.ok || !json?.data?.token) {
      throw new Error(t("common.requestFailed", { status: response.status }));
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
  // 别的标签页刚续过期，直接用它存下的
  const stored = readRawSession();
  const next = stored && stored.token !== session.token && accessStillValid(stored) ? stored : await refreshSession();
  // 已经换成别的账号时，不能拿新账号的令牌去写旧账号的内容
  if (!next || !sameAccount(session, next)) {
    return null;
  }
  session.token = next.token;
  session.refreshToken = next.refreshToken;
  session.expiresAt = next.expiresAt;
  return session;
}

/** 带令牌发一次请求；回 401 时续期后再发一次。没有可用登录态时抛 UNAUTHORIZED。 */
export async function fetchAuthed(session: RemoteSession, send: (token: string) => Promise<Response>): Promise<Response> {
  const ready = await prepareSession(session);
  if (!ready?.token) {
    throw new Error("UNAUTHORIZED");
  }
  const response = await send(ready.token);
  if (response.status !== 401 || !ready.refreshToken) {
    return response;
  }
  ready.expiresAt = 1;
  const next = await prepareSession(ready);
  return next?.token ? send(next.token) : response;
}

export async function request<T>(session: RemoteSession, method: string, path: string, body?: unknown): Promise<T> {
  const url = new URL(gatewayUrl(path), typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1");
  const response = await fetchAuthed(session, (token) =>
    fetchWithTimeout(url, {
      method,
      headers: wikiHeaders({
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      }),
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const json = (await response.json().catch(() => null)) as Envelope<T> | null;
  if (!json?.success) {
    throw new Error(json?.message || t("common.requestFailed", { status: response.status }));
  }
  return json.data as T;
}

/** 智能体 JSON 接口沿用原来的请求头和信封判断。401 续期重试与 request() 一致。 */
export async function requestAgentsJson<T>(path: string, session: RemoteSession, init?: RequestInit): Promise<{ response: Response; json: Envelope<T> | null; text: string }> {
  const response = await fetchAuthed(session, (token) =>
    fetch(gatewayUrl(path), {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    }),
  );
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

export async function requestAgentsStream(path: string, session: RemoteSession, init?: RequestInit): Promise<Response> {
  return fetchAuthed(session, (token) =>
    fetch(gatewayUrl(path), {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    }),
  );
}

async function authRemote(
  path: "/wiki/auth/login" | "/wiki/auth/register",
  body: { username: string; password: string; nickname?: string },
  fallback: string,
): Promise<RemoteSession> {
  const response = await fetchWithTimeout(gatewayUrl(path), {
    method: "POST",
    headers: wikiHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  }).catch((err: unknown) => {
    // 断网时浏览器抛 TypeError，原文是英文，换成能看懂的提示
    throw err instanceof TypeError ? new Error(t("common.networkFailed"), { cause: err }) : err;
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
  const response = await fetchAuthed(session, (token) =>
    fetchWithTimeout(gatewayUrl("/wiki/auth/change-password"), {
      method: "POST",
      headers: wikiHeaders({
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      }),
      body: JSON.stringify({ oldPassword, newPassword }),
    }),
  );
  const json = (await response.json().catch(() => null)) as Envelope<unknown> | null;
  if (!json?.success) {
    throw new Error(json?.message || (response.status === 404 ? t("store.changePasswordUnsupported") : t("common.failedToChangePassword")));
  }
}

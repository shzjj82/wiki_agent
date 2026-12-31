import { GATEWAY_BASE_URL, prepareSession, type RemoteSession } from "@/store/remoteStore";
import { documentVersion } from "@/lib/document/version";

export type DocumentSocketAction = "created" | "updated" | "deleted";

export type DocumentSocketItem = {
  id: string;
  title: string;
  parentId: string | null;
  teamId: string | null;
  version: number;
  updatedAt: string;
  actorId: string | null;
  clientId: string | null;
};

export type NotifySocketEvent =
  | { type: "ready"; bizCode: string; userId: string }
  | { type: "error"; message: string }
  | {
      type: "event";
      kind: "todo" | "notice";
      action: "created" | "updated" | "read-all";
      item?: unknown;
    }
  | {
      type: "event";
      kind: "document";
      action: DocumentSocketAction;
      item: DocumentSocketItem;
    };

type Listener = (event: NotifySocketEvent) => void;

const DEFAULT_PUBLIC_GATEWAY = "https://api.championsea.online";

/**
 * 与 HTTP 一样先走同源 `/wiki`（Vite、桌面服务和线上网页服务都会转发 upgrade）。
 * 前面的反代没有放行 WebSocket 时，再直连公网网关。
 */
export function socketBases(origin = window.location.origin, dev = import.meta.env.DEV): string[] {
  if (GATEWAY_BASE_URL) return [GATEWAY_BASE_URL];
  return dev || origin === DEFAULT_PUBLIC_GATEWAY ? [origin] : [origin, DEFAULT_PUBLIC_GATEWAY];
}

export function buildNotifySocketUrl(token: string, base = socketBases()[0]): string {
  const url = new URL("/wiki/notifications/socket", base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("token", token);
  return url.toString();
}

function parseDocumentSocketItem(raw: unknown): DocumentSocketItem | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id.trim() : "";
  if (!id) return null;
  const updatedAt = typeof row.updatedAt === "string" ? row.updatedAt : "";
  const version = documentVersion({ version: row.version, updatedAt });
  return {
    id,
    title: typeof row.title === "string" ? row.title : "",
    parentId: typeof row.parentId === "string" && row.parentId ? row.parentId : null,
    teamId: typeof row.teamId === "string" && row.teamId ? row.teamId : null,
    version,
    updatedAt: updatedAt || (version > 0 ? new Date(version).toISOString() : ""),
    actorId: typeof row.actorId === "string" && row.actorId ? row.actorId : null,
    clientId: typeof row.clientId === "string" && row.clientId ? row.clientId : null,
  };
}

export function parseNotifySocketEvent(raw: unknown): NotifySocketEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const type = typeof row.type === "string" ? row.type : "";
  if (type === "ready") {
    return {
      type: "ready",
      bizCode: typeof row.bizCode === "string" ? row.bizCode : "",
      userId: typeof row.userId === "string" ? row.userId : "",
    };
  }
  if (type === "error") {
    return { type: "error", message: typeof row.message === "string" ? row.message : "socket error" };
  }
  if (type === "event") {
    if (row.kind === "document") {
      const action =
        row.action === "created" || row.action === "updated" || row.action === "deleted"
          ? row.action
          : null;
      const item = parseDocumentSocketItem(row.item);
      if (!action || !item) return null;
      return { type: "event", kind: "document", action, item };
    }
    const kind = row.kind === "todo" || row.kind === "notice" ? row.kind : null;
    const action =
      row.action === "created" || row.action === "updated" || row.action === "read-all" ? row.action : null;
    if (!kind || !action) return null;
    return { type: "event", kind, action, item: row.item };
  }
  return null;
}

/** 登录后订阅 /wiki/notifications/socket；断线自动重连 */
export function connectNotifySocket(
  session: RemoteSession,
  onEvent: Listener,
): () => void {
  let closed = false;
  let socket: WebSocket | null = null;
  let retry = 0;
  let timer = 0;
  let pingTimer = 0;
  const bases = socketBases();
  let baseIndex = 0;

  const clearTimers = () => {
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
    if (pingTimer) {
      window.clearInterval(pingTimer);
      pingTimer = 0;
    }
  };

  const schedule = () => {
    if (closed) return;
    const wait = Math.min(30_000, 1000 * 2 ** Math.min(retry, 4));
    timer = window.setTimeout(() => {
      void open();
    }, wait);
  };

  const open = async () => {
    if (closed) return;
    clearTimers();
    try {
      const ready = await prepareSession(session);
      if (!ready?.token || closed) {
        schedule();
        return;
      }
      socket = new WebSocket(buildNotifySocketUrl(ready.token, bases[baseIndex]));
      let opened = false;
      socket.addEventListener("open", () => {
        retry = 0;
        opened = true;
        // 浏览器 WebSocket 无应用层 ping；服务端会 ping，这里只保活重连节奏
        pingTimer = window.setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) {
            try {
              socket.send(JSON.stringify({ type: "ping" }));
            } catch {
              // ignore
            }
          }
        }, 25_000);
      });
      socket.addEventListener("message", (ev) => {
        try {
          const parsed = parseNotifySocketEvent(JSON.parse(String(ev.data)));
          if (parsed) onEvent(parsed);
        } catch {
          // ignore malformed
        }
      });
      socket.addEventListener("close", () => {
        clearTimers();
        socket = null;
        if (!closed) {
          // 从没连上过才换地址；连上后断开的继续用这个
          if (!opened) baseIndex = (baseIndex + 1) % bases.length;
          retry += 1;
          schedule();
        }
      });
      socket.addEventListener("error", () => {
        try {
          socket?.close();
        } catch {
          // ignore
        }
      });
    } catch {
      retry += 1;
      schedule();
    }
  };

  void open();

  return () => {
    closed = true;
    clearTimers();
    try {
      socket?.close();
    } catch {
      // ignore
    }
    socket = null;
  };
}

const sharedSocketListeners = new Set<Listener>();
let sharedSocketStop: (() => void) | null = null;
let sharedSocketUsers = 0;
let sharedSocketKey = "";

/** 页头桌面和移动端各有一个铃铛，共用一条 socket */
export function retainNotifySocket(session: RemoteSession, onEvent: Listener): () => void {
  const key = session.token;
  sharedSocketListeners.add(onEvent);
  if (!sharedSocketStop || sharedSocketKey !== key) {
    sharedSocketStop?.();
    sharedSocketKey = key;
    sharedSocketStop = connectNotifySocket(session, (event) => {
      for (const listener of sharedSocketListeners) listener(event);
    });
  }
  sharedSocketUsers += 1;
  return () => {
    sharedSocketListeners.delete(onEvent);
    sharedSocketUsers -= 1;
    if (sharedSocketUsers > 0) return;
    sharedSocketStop?.();
    sharedSocketStop = null;
    sharedSocketKey = "";
    sharedSocketUsers = 0;
  };
}

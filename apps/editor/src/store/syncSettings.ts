export type SyncSettings = {
  /** 登录后有待同步内容时自动弹出提示。关掉后顶栏仍有「同步本地内容」入口。 */
  enabled: boolean;
};

const SETTINGS_KEY = "editor:sync-settings";
const DEFERRED_KEY = "editor:sync-deferred";
const RETURN_KEY = "editor:sync-return";

type Listener = (settings: SyncSettings) => void;

const listeners = new Set<Listener>();

export function readSyncSettings(): SyncSettings {
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as { enabled?: boolean; prompt?: boolean };
    return { enabled: parsed.enabled !== false && parsed.prompt !== false };
  } catch {
    return { enabled: true };
  }
}

export function writeSyncSettings(settings: SyncSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  listeners.forEach((listener) => listener(settings));
}

export function subscribeSyncSettings(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 点过「暂不同步」：这个标签页里不再自动弹，重新登录后再问。 */
export function deferSync(username: string): void {
  sessionStorage.setItem(DEFERRED_KEY, username);
}

export function isSyncDeferred(username: string): boolean {
  return sessionStorage.getItem(DEFERRED_KEY) === username;
}

export function clearSyncDeferral(): void {
  sessionStorage.removeItem(DEFERRED_KEY);
}

/** 登录前正在看的本机页面。同步完成后打开它在账号里的那一份。 */
export function rememberSyncReturn(localId: string): void {
  sessionStorage.setItem(RETURN_KEY, localId);
}

export function takeSyncReturn(): string | null {
  const id = sessionStorage.getItem(RETURN_KEY);
  sessionStorage.removeItem(RETURN_KEY);
  return id;
}

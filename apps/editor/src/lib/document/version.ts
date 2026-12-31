/**
 * 文档时间戳版本工具：
 * 统一用毫秒时间戳表示文档版本，前后端按同一口径比较，避免 ISO 字符串格式差异导致误判。
 */

export type VersionSource =
  | number
  | string
  | { version?: unknown; updatedAt?: unknown }
  | null
  | undefined;

/** 把文档对象、版本号或 ISO 时间统一换算为毫秒时间戳版本；无效时返回 0 */
export function documentVersion(source: VersionSource): number {
  if (source === null || source === undefined) {
    return 0;
  }
  if (typeof source === "number") {
    return Number.isFinite(source) && source > 0 ? Math.trunc(source) : 0;
  }
  if (typeof source === "string") {
    const trimmed = source.trim();
    if (!trimmed) {
      return 0;
    }
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric) && numeric > 0 && /^\d+$/.test(trimmed)) {
      return Math.trunc(numeric);
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
  }
  if (typeof source === "object") {
    const fromVersion =
      typeof source.version === "number" || typeof source.version === "string"
        ? documentVersion(source.version)
        : 0;
    if (fromVersion > 0) {
      return fromVersion;
    }
    if (typeof source.updatedAt === "string" || typeof source.updatedAt === "number") {
      return documentVersion(source.updatedAt);
    }
  }
  return 0;
}

/** 远端版本严格晚于当前打开版本时返回 true */
export function isNewerVersion(remoteVersion: number, currentVersion: number): boolean {
  if (!Number.isFinite(remoteVersion) || remoteVersion <= 0) {
    return false;
  }
  if (!Number.isFinite(currentVersion) || currentVersion <= 0) {
    return true;
  }
  return Math.trunc(remoteVersion) > Math.trunc(currentVersion);
}

/** 把毫秒时间戳版本格式化为便于阅读的时间文本 */
export function formatVersionTime(version: number, locale?: string): string {
  if (!Number.isFinite(version) || version <= 0) {
    return "";
  }
  const date = new Date(version);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  const sameDay =
    sameYear &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  try {
    return new Intl.DateTimeFormat(
      locale || undefined,
      sameDay
        ? { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }
        : sameYear
          ? { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }
          : { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false },
    ).format(date);
  } catch {
    return date.toISOString();
  }
}

let cachedClientId: string | null = null;

/** 当前编辑器标签页的唯一标识，用来区分“本页自己保存”和“AI / 其他窗口改写” */
export function editorClientId(): string {
  if (cachedClientId) {
    return cachedClientId;
  }
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    cachedClientId = `editor-${crypto.randomUUID()}`;
  } else {
    cachedClientId = `editor-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return cachedClientId;
}

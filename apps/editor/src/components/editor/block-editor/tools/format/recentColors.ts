/** 最近用过的文字色。存储键保持 editor:recent-text-colors。 */
const RECENT_KEY = "editor:recent-text-colors";
const RECENT_LIMIT = 5;

export function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter((item): item is string => typeof item === "string" && /^#[0-9a-f]{6}$/.test(item)).slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

export function rememberColor(value: string | null) {
  if (!value) {
    return;
  }
  const next = [value, ...readRecent().filter((item) => item !== value)].slice(0, RECENT_LIMIT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // 无痕模式写不进本地记录时，这次选择仍然生效。
  }
}

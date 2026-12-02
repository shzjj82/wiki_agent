const KEY = "editor:recent-pages";
const LIMIT = 8;

export function readRecentPageIds(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string").slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

/** 打开页面时记一笔，链接菜单的「最近访问」按这个顺序排。 */
export function rememberPageVisit(id: string) {
  const pageId = id.trim();
  if (!pageId) {
    return;
  }
  const next = [pageId, ...readRecentPageIds().filter((item) => item !== pageId)].slice(0, LIMIT);
  localStorage.setItem(KEY, JSON.stringify(next));
}

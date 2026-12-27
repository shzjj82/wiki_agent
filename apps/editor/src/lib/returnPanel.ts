export type ReturnPanel = "wiki" | "spotlight" | "work";

const KEY = "editor:return-panel";

/** 从面板里去登录前记下来，登录后回到同一个面板。只在这个标签页里有效。 */
export function rememberPanel(panel: ReturnPanel): void {
  try {
    sessionStorage.setItem(KEY, panel);
  } catch {
    // 存不了时，登录后停在正文
  }
}

/** 取出并清掉，保证只恢复一次 */
export function takePanel(): ReturnPanel | null {
  try {
    const value = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return value === "wiki" || value === "spotlight" || value === "work" ? value : null;
  } catch {
    return null;
  }
}

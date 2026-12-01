/** 宽屏是本机显示偏好，不跟页面内容一起同步。 */
const KEY = "editor:wide-page";

type Listener = (wide: boolean) => void;

const listeners = new Set<Listener>();

export function readWidePage(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function writeWidePage(wide: boolean): void {
  try {
    localStorage.setItem(KEY, wide ? "1" : "0");
  } catch {
    // 隐私模式写不进去时，这一次切换仍然通知当前页面。
  }
  listeners.forEach((listener) => listener(wide));
}

export function subscribeWidePage(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

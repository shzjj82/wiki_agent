/** 单词拼写是本机输入偏好，不跟页面内容一起同步。默认关闭。 */
const KEY = "editor:spellcheck";

type Listener = (enabled: boolean) => void;

const listeners = new Set<Listener>();

export function readSpellcheck(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function writeSpellcheck(enabled: boolean): void {
  try {
    localStorage.setItem(KEY, enabled ? "1" : "0");
  } catch {
    // 隐私模式写不进去时，这一次切换仍然通知当前页面。
  }
  listeners.forEach((listener) => listener(enabled));
}

export function subscribeSpellcheck(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const SPLASH_STYLE =
  "position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:#fff;color:#191919;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif";

function splashNode(): HTMLElement {
  let el = document.getElementById("boot-splash");
  if (!el) {
    el = document.createElement("div");
    el.id = "boot-splash";
    el.style.cssText = SPLASH_STYLE;
    el.textContent = "正在启动";
    document.body.appendChild(el);
  }
  return el;
}

/** 登录后或冷启动时把整屏「正在启动」盖回去，直到文章画出来 */
export function showBootSplash() {
  const el = splashNode();
  el.style.display = "flex";
}

export function hideBootSplash() {
  const el = document.getElementById("boot-splash");
  if (el) {
    el.style.display = "none";
  }
}

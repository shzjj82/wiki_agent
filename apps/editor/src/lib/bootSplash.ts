const SPLASH_STYLE =
  "position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:#fff;color:#191919;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif";

function splashLanguage(): string {
  try {
    const chosen = localStorage.getItem("editor:locale");
    if (chosen) return chosen;
  } catch {
    // 读不到设置时跟随浏览器
  }
  return typeof navigator === "undefined" ? "" : navigator.language;
}

/** 启动页标题：先看用户选的界面语言，再看浏览器。中文用「正在启动」，其余用 Starting。 */
export function bootSplashHeading(language = splashLanguage()): string {
  return language.toLowerCase().startsWith("zh") ? "正在启动" : "Starting";
}

function splashMarkup(): string {
  const heading = bootSplashHeading();
  return `<main>
<img alt="" src="/logo.png" width="64" height="64">
<h1 id="boot-splash-heading">${heading}</h1>
<div id="track" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div id="bar"></div></div>
</main>`;
}

function splashNode(): HTMLElement {
  let el = document.getElementById("boot-splash");
  if (!el) {
    el = document.createElement("div");
    el.id = "boot-splash";
    el.style.cssText = SPLASH_STYLE;
    el.innerHTML = splashMarkup();
    document.body.appendChild(el);
  } else if (!el.querySelector("main")) {
    el.innerHTML = splashMarkup();
  }
  const img = el.querySelector("img");
  if (img instanceof HTMLImageElement) {
    img.style.display = "block";
    img.style.margin = "0 auto";
  }
  const heading = el.querySelector("#boot-splash-heading");
  if (heading) {
    heading.textContent = bootSplashHeading();
  }
  return el;
}

/** 登录后或冷启动时把整屏启动页盖回去，直到文章画出来 */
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

import { isDesktopApp, openDesktopUrl } from "@/lib/ai/skills";

/** 一次链接该怎么处理。以后新增场景时先归到这里，再决定谁打开。 */
export type LinkAction =
  | { type: "external"; href: string }
  | { type: "mailto"; href: string }
  | { type: "internal" }
  | { type: "ignore" };

const MAX_HREF = 2000;

/**
 * 判断一个地址该留在应用里，还是交给系统默认浏览器 / 邮件。
 * baseHref 用来解析相对地址，并认出「还是当前这个应用」的链接。
 */
export function classifyLink(href: string, baseHref = ""): LinkAction {
  const raw = href.trim();
  if (!raw || raw.length > MAX_HREF || /[\u0000\r\n]/.test(raw)) {
    return { type: "ignore" };
  }
  if (/^mailto:/i.test(raw)) {
    return { type: "mailto", href: raw };
  }
  let url: URL;
  let base: URL | null = null;
  try {
    if (baseHref) {
      base = new URL(baseHref);
    }
    url = new URL(raw, base ?? undefined);
  } catch {
    return { type: "ignore" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { type: "ignore" };
  }
  if (url.username || url.password) {
    return { type: "ignore" };
  }
  if (base && url.origin === base.origin) {
    return { type: "internal" };
  }
  return { type: "external", href: url.toString() };
}

/** 站外 http(s)。站内、邮件和其他协议都不是。 */
export function desktopExternalUrl(href: string, pageHref: string): string | null {
  const action = classifyLink(href, pageHref);
  return action.type === "external" ? action.href : null;
}

async function openOutside(href: string): Promise<void> {
  if (isDesktopApp()) {
    await openDesktopUrl(href);
    return;
  }
  if (/^mailto:/i.test(href)) {
    window.location.href = href;
    return;
  }
  window.open(href, "_blank", "noopener,noreferrer");
}

export type OpenLinkOptions = {
  /** 用来判断相对地址和「是不是还在当前应用里」。缺省用当前页面。 */
  base?: string;
  /** 站内地址也打开。分享预览这种明确要离开当前视图的场景用。 */
  browser?: boolean;
};

/**
 * 统一打开链接。
 * 桌面端的站外网页和邮件交给系统默认程序；网页端新开标签。
 * 站内地址返回 false，调用方继续在应用里处理。browser 为真时站内地址也打开。
 */
export async function openLink(href: string, options?: OpenLinkOptions): Promise<boolean> {
  const base = options?.base ?? (typeof window === "undefined" ? "" : window.location.href);
  const action = classifyLink(href, options?.browser ? "" : base);
  if (action.type !== "external" && action.type !== "mailto") {
    return false;
  }
  await openOutside(action.href);
  return true;
}

function hrefFromLinkClick(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return null;
  }
  const node = event.target;
  if (!(node instanceof Element)) {
    return null;
  }
  const anchor = node.closest("a");
  if (!anchor || anchor.hasAttribute("download") || anchor.hasAttribute("data-page-id") || anchor.closest(".ce-link-panel")) {
    return null;
  }
  const selection = document.getSelection();
  if (selection && !selection.isCollapsed) {
    return null;
  }
  const href = anchor.getAttribute("href") ?? "";
  const action = classifyLink(href, window.location.href);
  if (action.type === "external" || action.type === "mailto") {
    return action.href;
  }
  return null;
}

/** 页面上的 <a> 点击都走 openLink。下载、站内页、正在选中的文字不拦截。 */
export function bindExternalLinks(): () => void {
  const onClick = (event: MouseEvent) => {
    const href = hrefFromLinkClick(event);
    if (!href) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void openLink(href);
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}

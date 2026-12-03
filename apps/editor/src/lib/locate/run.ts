import { openLink } from "@/lib/openLink";
import { type JumpMode, type LocateTarget, webpageUrl } from "./target";

export type LocateHandlers = {
  /** push / replace 写入历史，here 只停留在当前文档。 */
  openPage: (pageId: string, history: "push" | "replace" | "none") => void | Promise<void>;
  revealText: (text: string) => void;
  openUrl?: (url: string) => void | Promise<void>;
};

const MAX_DEPTH = 8;

function historyOf(mode: JumpMode | undefined): "push" | "replace" | "none" {
  if (mode === "replace") {
    return "replace";
  }
  if (mode === "here") {
    return "none";
  }
  return "push";
}

/** 定位里的网页跳转。真正打开交给 openLink。 */
export async function openLocateUrl(url: string): Promise<void> {
  const href = webpageUrl(url);
  if (!href) {
    return;
  }
  await openLink(href, { browser: true });
}

/** 按定位目标跳转。next 在当前这一步完成后再执行。 */
export async function runLocate(target: LocateTarget, handlers: LocateHandlers, depth = 0): Promise<void> {
  if (depth >= MAX_DEPTH) {
    return;
  }
  const mode = target.mode;
  if (target.type === "page" && target.pageId) {
    await handlers.openPage(target.pageId, historyOf(mode));
  } else if (target.type === "text" && target.text) {
    if (target.pageId && mode !== "here") {
      await handlers.openPage(target.pageId, historyOf(mode));
    }
    handlers.revealText(target.text);
  } else if (target.type === "url" && target.url) {
    await (handlers.openUrl ?? openLocateUrl)(target.url);
  }
  if (target.next) {
    await runLocate(target.next, handlers, depth + 1);
  }
}

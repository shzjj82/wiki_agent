import { headingLabel, headingLevel, type OutlineLevel } from "./outline";

export type OutlineItem = {
  id: string;
  level: OutlineLevel;
  text: string;
  el: HTMLElement;
};

export const HEADING_SELECTOR = "h1.ce-header, h2.ce-header, h3.ce-header, h4.ce-header";

export function collectHeadings(root: HTMLElement): OutlineItem[] {
  const nodes = root.querySelectorAll(HEADING_SELECTOR);
  const items: OutlineItem[] = [];
  nodes.forEach((node, index) => {
    if (!(node instanceof HTMLElement)) {
      return;
    }
    const level = headingLevel(node.tagName);
    const text = headingLabel(node.textContent ?? "");
    if (!level || !text) {
      return;
    }
    const block = node.closest(".ce-block");
    const id = block instanceof HTMLElement ? block.dataset.id || String(index) : String(index);
    items.push({ id, level, text, el: node });
  });
  return items;
}

export function scrollParent(root: HTMLElement): HTMLElement | null {
  const scroller = root.closest(".ws-scrollbar");
  return scroller instanceof HTMLElement ? scroller : null;
}

/** 滚到标题处，上方留一点余量 */
export function jumpToHeading(root: HTMLElement, item: OutlineItem): void {
  const scroller = scrollParent(root);
  if (!scroller) {
    item.el.scrollIntoView({ block: "start", behavior: "smooth" });
    return;
  }
  const next = scroller.scrollTop + (item.el.getBoundingClientRect().top - scroller.getBoundingClientRect().top) - 16;
  scroller.scrollTo({ top: Math.max(0, next), behavior: "smooth" });
}

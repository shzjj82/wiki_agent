import type { API } from "@editorjs/editorjs";
import { t } from "@/i18n";
import { commentQuote, commentSelection, findCommentMark, sameCommentMark } from "../commentMark";
import { closeCommentSidebar, openCommentSidebar } from "../commentPanel";

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M9 12h.01"/><path d="M12 12h.01"/><path d="M15 12h.01"/></svg>`;

/** 选中一个词后写评论。评论存在这个词的标签里。 */
export default class CommentInlineTool {
  static get isInline() {
    return true;
  }

  static get title() {
    return "Comment";
  }

  static get sanitize() {
    return {
      mark: {
        class: true,
        "data-comment-id": true,
        "data-comment": true,
        "data-comments": true,
      },
    };
  }

  private api: API;
  private button: HTMLButtonElement | null = null;

  constructor({ api }: { api: API }) {
    this.api = api;
  }

  render() {
    const button = document.createElement("button");
    button.type = "button";
    button.classList.add(this.api.styles.inlineToolButton, "ce-inline-tool--comment");
    button.innerHTML = ICON;
    button.title = t("comment.add");
    this.button = button;
    return button;
  }

  surround(range: Range | null) {
    if (!range) {
      return;
    }
    const mark = sameCommentMark(range);
    const quote = commentSelection(range.toString());
    if (!mark && (!quote || quote.length > 80)) {
      return;
    }
    openCommentSidebar({
      quote: commentQuote(mark?.textContent ?? quote),
      readOnly: false,
      mark,
      range: mark ? null : range.cloneRange(),
    });
  }

  checkState() {
    const mark = findCommentMark(document.getSelection()?.anchorNode ?? null);
    this.button?.classList.toggle(this.api.styles.inlineToolButtonActive, Boolean(mark));
    return Boolean(mark);
  }
}

export function bindCommentMarks(holder: HTMLElement, isReadOnly: () => boolean): () => void {
  const onClick = (event: MouseEvent) => {
    if (event.button !== 0) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const mark = target?.closest("mark.cdx-comment");
    if (!(mark instanceof HTMLElement) || !holder.contains(mark)) {
      return;
    }
    const selection = document.getSelection();
    if (selection && selection.rangeCount > 0 && !selection.isCollapsed && !sameCommentMark(selection.getRangeAt(0))) {
      return;
    }
    openCommentSidebar({
      quote: commentQuote(mark.textContent ?? ""),
      readOnly: isReadOnly(),
      mark,
      range: null,
    });
  };
  holder.addEventListener("click", onClick);
  return () => {
    holder.removeEventListener("click", onClick);
    closeCommentSidebar();
  };
}

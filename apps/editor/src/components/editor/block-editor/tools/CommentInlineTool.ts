import type { API } from "@editorjs/editorjs";
import { t } from "@/i18n";
import { lucideSvg } from "@/lib/lucideSvg";
import { commentQuote, commentSelection, findCommentMark, sameCommentMark } from "../comments/commentMark";
import { closeCommentSidebar, openCommentSidebar } from "../comments/commentPanel";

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
    button.innerHTML = lucideSvg("message-square", 20);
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

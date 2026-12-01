import type { LocalAttachment } from "@/lib/ai/chat";
import { addCommentRecord, applyComment, commentRecords, deleteCommentRecord, notifyCommentChange, removeComment, updateCommentRecord } from "./commentMark";

export type CommentTarget = {
  quote: string;
  readOnly: boolean;
  mark: HTMLElement | null;
  range: Range | null;
};

type Listener = (target: CommentTarget | null) => void;

let current: CommentTarget | null = null;
const listeners = new Set<Listener>();

export function commentTarget(): CommentTarget | null {
  return current;
}

export function openCommentSidebar(target: CommentTarget) {
  current = target;
  listeners.forEach((listener) => listener(current));
}

export function closeCommentSidebar() {
  if (!current) {
    return;
  }
  current = null;
  listeners.forEach((listener) => listener(null));
}

export function subscribeCommentSidebar(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * 底部输入框提交。editingId 有值时改那一条的文字，发布时间不动。
 * 没有 editingId 时给这个词再加一条。
 */
export function commitComment(
  target: CommentTarget,
  note: string,
  editingId: string | null = null,
  attachments: LocalAttachment[] = [],
): HTMLElement | null {
  if (target.mark) {
    if (editingId) {
      if (!updateCommentRecord(target.mark, editingId, note, attachments)) {
        return target.mark;
      }
      notifyCommentChange(target.mark);
      return target.mark;
    }
    const added = addCommentRecord(target.mark, note, Date.now(), attachments);
    if (!added) {
      return target.mark;
    }
    notifyCommentChange(target.mark);
    return target.mark;
  }
  if (!target.range) {
    return null;
  }
  const created = applyComment(target.range, note, Date.now(), attachments);
  if (created) {
    notifyCommentChange(created);
  }
  return created;
}

export function removeCommentItem(mark: HTMLElement, id: string): HTMLElement | null {
  const left = deleteCommentRecord(mark, id);
  if (left.length === 0) {
    const parent = mark.parentNode;
    removeComment(mark);
    if (parent) {
      notifyCommentChange(parent);
    }
    return null;
  }
  notifyCommentChange(mark);
  return mark;
}

export function recordsOf(mark: HTMLElement | null) {
  return mark ? commentRecords(mark) : [];
}

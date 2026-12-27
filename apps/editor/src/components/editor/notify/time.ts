import { fineTodoStatus, noticeKind, type NotifyNotice, type NotifyTodo } from "@/store/notifyStore";

export function formatDay(value: string, locale: string): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleDateString(locale, { month: "short", day: "numeric" });
}

export function formatWhen(value: string | null, locale: string): string {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleString(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** 起止日期。只有一端时显示那一端，都没有时为空 */
export function rangeDue(start: string, end: string, locale: string): string {
  const from = start ? formatDay(start, locale) : "";
  const to = end ? formatDay(end, locale) : "";
  return from && to && start !== end ? `${from} – ${to}` : to || from;
}

export function todoDue(todo: NotifyTodo, locale: string): string {
  const start =
    (typeof todo.startsAt === "string" && todo.startsAt) ||
    (typeof todo.data?.start === "string" ? todo.data.start : "");
  const end = typeof todo.data?.end === "string" ? todo.data.end : "";
  if (end) {
    return rangeDue(start, end, locale);
  }
  return formatWhen(todo.dueAt, locale);
}

export function todoStatusKey(todo: NotifyTodo): "notify.statusInProgress" | "notify.statusPending" {
  return fineTodoStatus(todo) === "in_progress" ? "notify.statusInProgress" : "notify.statusPending";
}

export function noticeKindKey(
  notice: NotifyNotice,
): "notify.noticeStarted" | "notify.noticeProgress" | "notify.noticeOverdue" | null {
  const kind = noticeKind(notice);
  if (kind === "todo.started") return "notify.noticeStarted";
  if (kind === "todo.progress") return "notify.noticeProgress";
  if (kind === "todo.overdue" || kind === "todo.due") return "notify.noticeOverdue";
  return null;
}

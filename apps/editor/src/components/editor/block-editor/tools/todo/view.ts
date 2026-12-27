import { t } from "@/i18n";
import { createTodo, deleteTodo, updateTodoMergingData } from "@/store/notifyStore";
import { loadSession } from "@/store/remoteStore";
import { lucideSvg } from "@/lib/lucideSvg";
import { DAY, formatPretty, isoFromDate, monthWeeks, packGantt, todayIso, utcDay, type GanttSegment } from "./dates";
import {
  blankItem,
  displayStatus,
  isEnded,
  reopenStatus,
  statusLabel,
  upsertPayload,
  type Tab,
  type TodoItem,
  type TodoStatus,
} from "./model";
import { hasVisibleWorkTodo, readyListIdTodo, syncRemoteTodosTodo } from "./sync";
import type { TodoBlockTool } from "../TodoBlockTool";

const LIST_ICON = lucideSvg("list-todo", 16);
const GANTT_ICON = lucideSvg("chart-no-axes-gantt", 16);
const CHECK_ICON = lucideSvg("check", 16);
const CALENDAR_ICON = lucideSvg("calendar", 16);
const REMOVE_ICON = lucideSvg("trash", 16);
const CANCEL_ICON = lucideSvg("circle-x", 16);
const RESTORE_ICON = lucideSvg("rotate-ccw", 16);
const ADD_ICON = lucideSvg("plus", 16);
const CHEVRON_ICON = lucideSvg("chevron-down", 14);
const EMPTY_ICON = lucideSvg("inbox", 48);
const STATUS_ORDER: TodoStatus[] = ["pending", "in_progress", "done", "cancelled"];

function nextTodoStatus(status: TodoStatus): TodoStatus {
  if (status === "pending") return "in_progress";
  if (status === "in_progress") return "done";
  return "pending";
}

function nextStatusLabel(status: TodoStatus): string {
  if (status === "pending") return t("todo.startTask");
  if (status === "in_progress") return t("todo.finishTask");
  if (status === "cancelled") return t("todo.restore");
  return t("todo.reopen");
}

function textWidth(input: HTMLInputElement): number {
  const probe = document.createElement("span");
  const style = getComputedStyle(input);
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.whiteSpace = "pre";
  probe.style.font = style.font;
  probe.textContent = input.value;
  document.body.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

export function visibleItemsTodo(tool: TodoBlockTool): TodoItem[] {
  return tool.data.items.filter((item) => {
    // 没有正文的那一行是给编辑用的占位，只读时不显示
    if (tool.readOnly && !item.text.trim()) {
      return false;
    }
    if (tool.tab === "ended") {
      return isEnded(item.status);
    }
    // 未开始 / 进行中按展示态分栏（通知关闭时，到了开始日的 pending 会出现在「进行中」）
    const shown = displayStatus(item, tool.data.notify);
    if (tool.tab === "in_progress") {
      return shown === "in_progress";
    }
    return shown === "pending";
  });
}

export function emptyTabMessageTodo(tool: TodoBlockTool): string {
  // 分享页没有页面 id，也不拉列表；快照里没带任务时说明原因
  if (tool.readOnly && !tool.getPageId() && tool.data.listId && !hasVisibleWorkTodo(tool)) {
    return t("todo.snapshotEmpty");
  }
  if (tool.tab === "ended") {
    return t("todo.emptyEnded");
  }
  if (tool.tab === "in_progress") {
    return t("todo.emptyInProgress");
  }
  return t("todo.emptyPending");
}

export function paintTodo(tool: TodoBlockTool) {
  closeCalendarTodo(tool);
  closeStatusMenuTodo(tool);
  const focusId = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.todoFocus : undefined;
  const body = tool.gantt ? ganttViewTodo(tool) : listViewTodo(tool);
  tool.wrapper.replaceChildren(headerTodo(tool), body, footerTodo(tool));
  if (tool.notice) {
    const notice = document.createElement("p");
    notice.className = "cdx-todo__notice";
    notice.setAttribute("role", "alert");
    notice.textContent = tool.notice;
    tool.wrapper.append(notice);
  }
  scheduleGanttHeightTodo(tool, body);
  if (!focusId) {
    return;
  }
  const next = tool.wrapper.querySelector<HTMLElement>(`[data-todo-focus="${CSS.escape(focusId)}"]`);
  next?.focus();
}

export function scheduleGanttHeightTodo(tool: TodoBlockTool, body: HTMLElement) {
  if (tool.heightFrame) {
    window.cancelAnimationFrame(tool.heightFrame);
  }
  let tries = 0;
  const run = () => {
    tool.heightFrame = 0;
    if (!tool.wrapper.contains(body)) {
      return;
    }
    tries += 1;
    if ((!body.isConnected || body.clientWidth <= 0) && tries < 60) {
      tool.heightFrame = window.requestAnimationFrame(run);
      return;
    }
    if (body.clientWidth <= 0) {
      return;
    }
    lockToGanttHeightTodo(tool, body);
  };
  tool.heightFrame = window.requestAnimationFrame(run);
}

export function lockToGanttHeightTodo(tool: TodoBlockTool, body: HTMLElement) {
  const gantt = body.classList.contains("cdx-todo__gantt") ? body : ganttViewTodo(tool);
  const measuring = gantt !== body;
  if (measuring) {
    gantt.style.position = "absolute";
    gantt.style.visibility = "hidden";
    gantt.style.pointerEvents = "none";
    gantt.style.left = "0";
    gantt.style.width = `${body.clientWidth}px`;
    body.style.position = "relative";
    body.append(gantt);
  }
  const height = gantt.getBoundingClientRect().height;
  if (measuring) {
    gantt.remove();
  }
  if (height <= 0) {
    return;
  }
  body.style.height = `${Math.ceil(height)}px`;
  body.style.overflowY = "auto";
  revealPendingItemTodo(tool);
}

export function revealPendingItemTodo(tool: TodoBlockTool) {
  const id = tool.pendingScrollId;
  if (!id) {
    return;
  }
  const input = tool.wrapper.querySelector<HTMLInputElement>(`[data-todo-focus="${CSS.escape(id)}"]`);
  const scroller = input?.closest<HTMLElement>(".cdx-todo__list");
  if (!input || !scroller) {
    return;
  }
  tool.pendingScrollId = null;
  const row = input.closest<HTMLElement>(".cdx-todo__body") ?? input;
  const top = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  const bottom = top + row.getBoundingClientRect().height;
  const padding = 8;
  if (bottom > scroller.scrollTop + scroller.clientHeight) {
    scroller.scrollTop = bottom - scroller.clientHeight + padding;
  } else if (top < scroller.scrollTop) {
    scroller.scrollTop = Math.max(0, top - padding);
  }
  input.focus({ preventScroll: true });
}

export function headerTodo(tool: TodoBlockTool): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "cdx-todo__head";
  if (!tool.gantt) {
    bar.append(tabsTodo(tool));
  }
  if (!tool.readOnly && tool.getPageId() && !loadSession()) {
    const local = document.createElement("span");
    local.className = "cdx-todo__local";
    local.textContent = t("todo.localOnly");
    local.title = t("todo.localOnlyHint");
    bar.append(local);
  }
  bar.append(notifyControlTodo(tool));
  return bar;
}

export function tabsTodo(tool: TodoBlockTool): HTMLElement {
  const group = document.createElement("div");
  group.className = "cdx-todo__tabs";
  group.append(
    tabButtonTodo(tool, "pending", t("todo.pending")),
    tabButtonTodo(tool, "in_progress", t("todo.inProgress")),
    tabButtonTodo(tool, "ended", t("todo.ended")),
  );
  return group;
}

export function tabButtonTodo(tool: TodoBlockTool, tab: Tab, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `cdx-todo__tab${tool.tab === tab ? " is-active" : ""}`;
  button.textContent = label;
  button.addEventListener("click", () => {
    tool.tab = tab;
    paintTodo(tool);
  });
  return button;
}

export function notifyControlTodo(tool: TodoBlockTool): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `cdx-todo__notify${tool.data.notify ? " is-on" : ""}`;
  button.title = t("todo.notifyHint");
  button.disabled = tool.readOnly;
  button.setAttribute("aria-pressed", tool.data.notify ? "true" : "false");
  const knob = document.createElement("span");
  knob.className = "cdx-todo__switch";
  knob.setAttribute("aria-hidden", "true");
  const caption = document.createElement("span");
  caption.textContent = t("todo.notify");
  button.append(knob, caption);
  button.addEventListener("click", () => {
    tool.data.notify = !tool.data.notify;
    tool.commit();
    paintTodo(tool);
    void syncRemoteTodosTodo(tool);
  });
  return button;
}

export function listViewTodo(tool: TodoBlockTool): HTMLElement {
  const list = document.createElement("div");
  list.className = "cdx-todo__list";
  const items = visibleItemsTodo(tool);
  if (tool.loading && !hasVisibleWorkTodo(tool)) {
    list.append(loadingStateTodo(tool));
    return list;
  }
  if (!items.length) {
    list.append(emptyStateTodo(tool, emptyTabMessageTodo(tool)));
    return list;
  }
  for (const item of items) {
    list.append(itemRowTodo(tool, item));
  }
  return list;
}

export function emptyStateTodo(_tool: TodoBlockTool, message: string): HTMLElement {
  const empty = document.createElement("div");
  empty.className = "cdx-todo__empty";
  const icon = document.createElement("span");
  icon.className = "cdx-todo__empty-icon";
  icon.innerHTML = EMPTY_ICON;
  icon.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.textContent = message;
  empty.append(icon, text);
  return empty;
}

export function loadingStateTodo(_tool: TodoBlockTool): HTMLElement {
  const box = document.createElement("div");
  box.className = "cdx-todo__loading";
  box.setAttribute("role", "status");
  const spinner = document.createElement("span");
  spinner.className = "cdx-todo__spinner";
  spinner.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.textContent = t("todo.loading");
  box.append(spinner, text);
  return box;
}

export function itemRowTodo(tool: TodoBlockTool, item: TodoItem): HTMLElement {
  const shown = displayStatus(item, tool.data.notify);
  const ended = isEnded(item.status);
  const row = document.createElement("div");
  row.className = `cdx-todo__item is-${item.status}${shown === "in_progress" && item.status === "pending" ? " is-due-start" : ""}${tool.onOpenDetail && !tool.readOnly ? " is-openable" : ""}`;
  if (tool.onOpenDetail && !tool.readOnly) {
    row.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest("button, input, a, .cdx-todo__flow")) return;
      openEditDetailTodo(tool, item);
    });
  }

  const check = document.createElement("button");
  check.type = "button";
  check.className = `cdx-todo__check${item.status === "done" ? " is-checked" : ""}${item.status === "cancelled" ? " is-cancelled" : ""}`;
  check.disabled = tool.readOnly;
  check.innerHTML = CHECK_ICON;
  check.setAttribute("aria-pressed", item.status === "done" ? "true" : "false");
  check.setAttribute(
    "aria-label",
    item.status === "done" ? t("todo.reopen") : item.status === "pending" ? t("todo.startTask") : t("todo.finishTask"),
  );
  check.addEventListener("click", () => {
    if (row.classList.contains("is-striking") || row.classList.contains("is-leaving")) {
      return;
    }
    if (item.status === "cancelled") {
      return;
    }
    if (item.status === "done") {
      item.status = reopenStatus(item);
      tool.tab = item.status === "in_progress" ? "in_progress" : "pending";
      tool.commit();
      void syncRemoteTodosTodo(tool);
      paintTodo(tool);
      return;
    }
    if (item.status === "pending") {
      item.status = "in_progress";
      tool.tab = "in_progress";
      tool.commit();
      void syncRemoteTodosTodo(tool);
      paintTodo(tool);
      return;
    }
    finishItemTodo(tool, item, row, check);
  });

  const body = document.createElement("div");
  body.className = "cdx-todo__body";

  const titleRow = document.createElement("div");
  titleRow.className = "cdx-todo__title-row";
  const badge = document.createElement("span");
  badge.className = `cdx-todo__badge is-${shown}`;
  badge.textContent = statusLabel(shown);
  const text = document.createElement("input");
  text.type = "text";
  text.className = "cdx-todo__text";
  text.value = item.text;
  text.placeholder = t("todo.placeholder");
  text.disabled = tool.readOnly || item.status === "cancelled";
  text.readOnly = Boolean(tool.onOpenDetail) && !tool.readOnly && item.status !== "cancelled";
  text.dataset.todoFocus = item.id;
  text.addEventListener("input", () => {
    if (text.readOnly) {
      return;
    }
    item.text = text.value;
    tool.commit();
  });
  text.addEventListener("click", () => {
    if (text.readOnly) {
      openEditDetailTodo(tool, item);
    }
  });
  text.addEventListener("keydown", (event) => {
    if (text.readOnly && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      openEditDetailTodo(tool, item);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      insertAfterTodo(tool, item.id);
    }
    if (event.key === "Backspace" && text.value === "") {
      event.preventDefault();
      if (tool.data.items.length <= 1) {
        deleteBlockTodo(tool);
      } else {
        removeItemTodo(tool, item.id);
      }
    }
  });
  titleRow.append(badge, text);

  const cancelOrRestore = document.createElement("button");
  cancelOrRestore.type = "button";
  cancelOrRestore.className = "cdx-todo__cancel";
  cancelOrRestore.hidden = tool.readOnly;
  if (item.status === "cancelled") {
    cancelOrRestore.innerHTML = RESTORE_ICON;
    cancelOrRestore.title = t("todo.restore");
    cancelOrRestore.setAttribute("aria-label", t("todo.restore"));
    cancelOrRestore.addEventListener("click", () => {
      item.status = reopenStatus(item);
      tool.tab = item.status === "in_progress" ? "in_progress" : "pending";
      tool.commit();
      void syncRemoteTodosTodo(tool);
      paintTodo(tool);
    });
  } else if (!ended) {
    cancelOrRestore.innerHTML = CANCEL_ICON;
    cancelOrRestore.title = t("todo.cancel");
    cancelOrRestore.setAttribute("aria-label", t("todo.cancel"));
    cancelOrRestore.addEventListener("click", () => {
      item.status = "cancelled";
      tool.commit();
      void syncRemoteTodosTodo(tool);
      if (tool.tab !== "ended") {
        row.classList.add("is-leaving");
        const fade = window.setTimeout(() => {
          tool.leaveTimers = tool.leaveTimers.filter((timer) => timer !== fade);
          paintTodo(tool);
        }, 280);
        tool.leaveTimers.push(fade);
      } else {
        paintTodo(tool);
      }
    });
  } else {
    cancelOrRestore.hidden = true;
  }

  const flow = flowButtonTodo(tool, item, row, check);

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "cdx-todo__remove";
  remove.innerHTML = REMOVE_ICON;
  remove.hidden = tool.readOnly;
  remove.title = t("todo.remove");
  remove.setAttribute("aria-label", t("todo.remove"));
  remove.addEventListener("click", () => {
    const label = item.text.trim() || t("todo.placeholder");
    const ask = tool.confirmRemove;
    if (!ask) return;
    void ask(label).then((ok) => {
      if (ok) removeItemTodo(tool, item.id);
    });
  });

  const actions = document.createElement("div");
  actions.className = "cdx-todo__actions";
  actions.append(dateRangeTodo(tool, item), cancelOrRestore, remove);

  body.append(titleRow, actions);
  row.append(check, body);
  if (flow) row.append(flow);
  return row;
}

export function flowButtonTodo(tool: TodoBlockTool, item: TodoItem, row: HTMLElement, check: HTMLButtonElement): HTMLElement | null {
  if (tool.readOnly) return null;
  const next = nextTodoStatus(item.status);
  const box = document.createElement("div");
  box.className = "cdx-todo__flow";

  const main = document.createElement("button");
  main.type = "button";
  main.className = "cdx-todo__flow-main";
  main.textContent = nextStatusLabel(item.status);
  main.addEventListener("click", (event) => {
    event.stopPropagation();
    applyStatusTodo(tool, item, next, row, check);
  });

  const more = document.createElement("button");
  more.type = "button";
  more.className = "cdx-todo__flow-more";
  more.innerHTML = CHEVRON_ICON;
  more.title = t("todo.otherStatus");
  more.setAttribute("aria-label", t("todo.otherStatus"));
  more.setAttribute("aria-haspopup", "menu");
  more.addEventListener("click", (event) => {
    event.stopPropagation();
    openStatusMenuTodo(tool, box, item, row, check);
  });

  box.append(main, more);
  return box;
}

export function applyStatusTodo(tool: TodoBlockTool, item: TodoItem, status: TodoStatus, row: HTMLElement, check: HTMLButtonElement) {
  if (item.status === status) return;
  if (row.classList.contains("is-striking") || row.classList.contains("is-leaving")) return;
  closeStatusMenuTodo(tool);
  if (status === "done" && tool.tab !== "ended") {
    finishItemTodo(tool, item, row, check);
    return;
  }
  if (status === "cancelled" && tool.tab !== "ended") {
    item.status = "cancelled";
    tool.commit();
    void syncRemoteTodosTodo(tool);
    row.classList.add("is-leaving");
    const fade = window.setTimeout(() => {
      tool.leaveTimers = tool.leaveTimers.filter((timer) => timer !== fade);
      paintTodo(tool);
    }, 280);
    tool.leaveTimers.push(fade);
    return;
  }
  item.status = status;
  tool.tab = status === "in_progress" ? "in_progress" : status === "pending" ? "pending" : "ended";
  tool.commit();
  void syncRemoteTodosTodo(tool);
  paintTodo(tool);
}

export function openStatusMenuTodo(tool: TodoBlockTool, anchor: HTMLElement, item: TodoItem, row: HTMLElement, check: HTMLButtonElement) {
  if (tool.statusMenu && tool.statusMenuAnchor === anchor) {
    closeStatusMenuTodo(tool);
    return;
  }
  closeStatusMenuTodo(tool);
  closeCalendarTodo(tool);
  const next = nextTodoStatus(item.status);
  const menu = document.createElement("div");
  menu.className = "cdx-todo__status-menu";
  menu.setAttribute("role", "menu");
  menu.addEventListener("pointerdown", (event) => event.stopPropagation());
  for (const status of STATUS_ORDER) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "cdx-todo__status-option";
    option.setAttribute("role", "menuitem");
    option.textContent = statusLabel(status);
    if (status === item.status) {
      option.classList.add("is-current");
      option.setAttribute("aria-current", "true");
    }
    if (status === next) option.classList.add("is-next");
    option.addEventListener("click", (event) => {
      event.stopPropagation();
      if (status === item.status) {
        closeStatusMenuTodo(tool);
        return;
      }
      applyStatusTodo(tool, item, status, row, check);
    });
    menu.append(option);
  }
  document.body.append(menu);
  tool.statusMenu = menu;
  tool.statusMenuAnchor = anchor;
  anchor.classList.add("is-open");
  placeStatusMenuTodo(tool, menu, anchor);
  document.addEventListener("pointerdown", tool.onStatusPointer, true);
  document.addEventListener("keydown", tool.onStatusKey, true);
}

export function placeStatusMenuTodo(_tool: TodoBlockTool, menu: HTMLElement, anchor: HTMLElement) {
  const rect = anchor.getBoundingClientRect();
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  let top = rect.bottom + 6;
  if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
  let left = rect.right - width;
  if (left < 8) left = 8;
  if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;
}

export function closeStatusMenuTodo(tool: TodoBlockTool) {
  tool.statusMenuAnchor?.classList.remove("is-open");
  tool.statusMenu?.remove();
  tool.statusMenu = null;
  tool.statusMenuAnchor = null;
  document.removeEventListener("pointerdown", tool.onStatusPointer, true);
  document.removeEventListener("keydown", tool.onStatusKey, true);
}

export function finishItemTodo(tool: TodoBlockTool, item: TodoItem, row: HTMLElement, check: HTMLButtonElement) {
  item.status = "done";
  tool.commit();
  void syncRemoteTodosTodo(tool);
  check.classList.add("is-checked");
  check.setAttribute("aria-pressed", "true");
  check.disabled = true;
  row.querySelector<HTMLButtonElement>(".cdx-todo__range")?.setAttribute("disabled", "");
  const text = row.querySelector<HTMLInputElement>(".cdx-todo__text");
  const width = text ? textWidth(text) : 0;
  row.classList.add("is-striking");
  window.requestAnimationFrame(() => {
    text?.style.setProperty("--todo-strike", `${width}px`);
  });
  const strike = window.setTimeout(() => {
    row.classList.add("is-leaving");
    const fade = window.setTimeout(() => {
      tool.leaveTimers = tool.leaveTimers.filter((timer) => timer !== strike && timer !== fade);
      paintTodo(tool);
    }, 320);
    tool.leaveTimers.push(fade);
  }, 340);
  tool.leaveTimers.push(strike);
}

export function dateRangeTodo(tool: TodoBlockTool, item: TodoItem): HTMLButtonElement {
  const locked = isEnded(item.status);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cdx-todo__range";
  button.disabled = tool.readOnly || locked;
  button.dataset.todoFocus = `${item.id}:range`;
  const icon = document.createElement("span");
  icon.className = "cdx-todo__range-icon";
  icon.innerHTML = CALENDAR_ICON;
  icon.setAttribute("aria-hidden", "true");
  const start = document.createElement("span");
  start.className = "cdx-todo__date";
  start.dataset.side = "start";
  start.textContent = item.start ? formatPretty(item.start) : t("todo.startDate");
  const sep = document.createElement("span");
  sep.className = "cdx-todo__range-sep";
  sep.textContent = t("todo.to");
  const end = document.createElement("span");
  end.className = "cdx-todo__date";
  end.dataset.side = "end";
  end.textContent = item.end ? formatPretty(item.end) : t("todo.endDate");
  button.append(icon, start, sep, end);
  if (locked) {
    return button;
  }
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    openCalendarTodo(tool, button, item);
  });
  return button;
}

export function closeCalendarTodo(tool: TodoBlockTool) {
  const finish = tool.onCalendarClose;
  tool.onCalendarClose = null;
  finish?.();
  tool.calendarAnchor?.classList.remove("is-open");
  tool.calendar?.remove();
  tool.calendar = null;
  tool.calendarAnchor = null;
  document.removeEventListener("pointerdown", tool.onCalendarPointer, true);
  document.removeEventListener("keydown", tool.onCalendarKey, true);
}

export function openCalendarTodo(tool: TodoBlockTool, anchor: HTMLElement, item: TodoItem) {
  if (tool.calendar && tool.calendarAnchor === anchor) {
    closeCalendarTodo(tool);
    return;
  }
  closeCalendarTodo(tool);
  closeStatusMenuTodo(tool);
  const selected = item.start || item.end || todayIso();
  const [startYear, startMonth] = selected.split("-").map(Number);
  let year = startYear;
  let month = startMonth;
  let draftStart = item.start;
  let draftEnd = item.end;
  let hoverIso = "";
  let picking: "start" | "end" = "start";
  let settled = false;

  const pop = document.createElement("div");
  pop.className = "cdx-todo__calendar";
  pop.addEventListener("pointerdown", (event) => event.stopPropagation());

  const shift = (amount: number) => {
    const next = new Date(year, month - 1 + amount, 1);
    year = next.getFullYear();
    month = next.getMonth() + 1;
    render();
  };

  const syncField = () => {
    const startLabel = anchor.querySelector<HTMLElement>("[data-side='start']");
    const endLabel = anchor.querySelector<HTMLElement>("[data-side='end']");
    if (startLabel) {
      startLabel.textContent = draftStart ? formatPretty(draftStart) : t("todo.startDate");
      startLabel.classList.toggle("is-picking", picking === "start");
    }
    if (endLabel) {
      endLabel.textContent = draftEnd ? formatPretty(draftEnd) : t("todo.endDate");
      endLabel.classList.toggle("is-picking", picking === "end");
    }
  };

  const render = () => {
    pop.replaceChildren();
    const onHover = (iso: string) => {
      if (picking !== "end" || hoverIso === iso) {
        return;
      }
      hoverIso = iso;
      render();
    };
    const onPick = (iso: string) => {
      if (picking === "start") {
        draftStart = iso;
        draftEnd = "";
        hoverIso = "";
        picking = "end";
        syncField();
        render();
        return;
      }
      if (draftStart && utcDay(iso) < utcDay(draftStart)) {
        draftEnd = draftStart;
        draftStart = iso;
      } else {
        draftEnd = iso;
      }
      item.start = draftStart;
      item.end = draftEnd;
      settled = true;
      tool.commit();
      closeCalendarTodo(tool);
      paintTodo(tool);
      void syncRemoteTodosTodo(tool);
    };
    const panels = document.createElement("div");
    panels.className = "cdx-todo__cal-panels";
    panels.append(
      monthPanelTodo(tool, year, month, true, shift, onHover, onPick, draftStart, draftEnd, hoverIso, picking),
      monthPanelTodo(tool, year, month + 1, false, shift, onHover, onPick, draftStart, draftEnd, hoverIso, picking),
    );
    pop.append(panels);
  };

  tool.onCalendarClose = () => {
    if (settled || !draftStart || draftEnd) {
      return;
    }
    item.start = draftStart;
    item.end = draftStart;
    tool.commit();
    void syncRemoteTodosTodo(tool);
  };

  anchor.classList.add("is-open");
  syncField();
  render();
  document.body.append(pop);
  tool.calendar = pop;
  tool.calendarAnchor = anchor;
  placeCalendarTodo(tool, pop, anchor);
  document.addEventListener("pointerdown", tool.onCalendarPointer, true);
  document.addEventListener("keydown", tool.onCalendarKey, true);
}

export function monthPanelTodo(
  tool: TodoBlockTool,
  year: number,
  month: number,
  leading: boolean,
  shift: (amount: number) => void,
  onHover: (iso: string) => void,
  onPick: (iso: string) => void,
  draftStart: string,
  draftEnd: string,
  hoverIso: string,
  picking: "start" | "end",
): HTMLElement {
  const shown = new Date(year, month - 1, 1);
  const shownYear = shown.getFullYear();
  const shownMonth = shown.getMonth() + 1;
  const panel = document.createElement("div");
  panel.className = "cdx-todo__cal-panel";

  const head = document.createElement("div");
  head.className = "cdx-todo__cal-head";
  const leftNav = document.createElement("div");
  leftNav.className = "cdx-todo__cal-navs";
  const rightNav = document.createElement("div");
  rightNav.className = "cdx-todo__cal-navs";
  if (leading) {
    leftNav.append(
      calNavTodo(tool, "«", t("todo.prevMonth"), () => shift(-12)),
      calNavTodo(tool, "‹", t("todo.prevMonth"), () => shift(-1)),
    );
  } else {
    rightNav.append(
      calNavTodo(tool, "›", t("todo.nextMonth"), () => shift(1)),
      calNavTodo(tool, "»", t("todo.nextMonth"), () => shift(12)),
    );
  }
  const title = document.createElement("div");
  title.className = "cdx-todo__cal-title";
  title.textContent = t("todo.month", { year: shownYear, month: shownMonth });
  head.append(leftNav, title, rightNav);

  const week = document.createElement("div");
  week.className = "cdx-todo__cal-week";
  for (const name of t("todo.weekdays").split(",")) {
    const cell = document.createElement("span");
    cell.textContent = name;
    week.append(cell);
  }

  const grid = document.createElement("div");
  grid.className = "cdx-todo__cal-grid";
  const lead = (new Date(shownYear, shownMonth - 1, 1).getDay() + 6) % 7;
  const origin = new Date(shownYear, shownMonth - 1, 1 - lead);
  const today = todayIso();
  const previewEnd = picking === "end" && hoverIso ? hoverIso : draftEnd;
  const from = draftStart && previewEnd ? Math.min(utcDay(draftStart), utcDay(previewEnd)) : 0;
  const to = draftStart && previewEnd ? Math.max(utcDay(draftStart), utcDay(previewEnd)) : 0;
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(origin);
    date.setDate(origin.getDate() + index);
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "cdx-todo__cal-day";
    if (date.getMonth() !== shownMonth - 1) {
      cell.classList.add("is-out");
    }
    const dayUtc = utcDay(iso);
    if (draftStart && previewEnd && dayUtc > from && dayUtc < to) {
      cell.classList.add("is-in-range");
    }
    if (draftStart && iso === draftStart) {
      cell.classList.add("is-selected", "is-start");
    }
    if (previewEnd && iso === previewEnd) {
      cell.classList.add("is-selected", "is-end");
    }
    if (iso === today) {
      cell.classList.add("is-today");
    }
    cell.textContent = String(date.getDate());
    cell.addEventListener("mouseenter", () => onHover(iso));
    cell.addEventListener("click", () => onPick(iso));
    grid.append(cell);
  }

  panel.append(head, week, grid);
  return panel;
}

export function calNavTodo(_tool: TodoBlockTool, label: string, aria: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cdx-todo__cal-nav";
  button.textContent = label;
  button.setAttribute("aria-label", aria);
  button.addEventListener("click", onClick);
  return button;
}

export function placeCalendarTodo(_tool: TodoBlockTool, pop: HTMLElement, anchor: HTMLElement) {
  const rect = anchor.getBoundingClientRect();
  const width = pop.offsetWidth;
  const height = pop.offsetHeight;
  let top = rect.bottom + 6;
  if (top + height > window.innerHeight - 8) {
    top = Math.max(8, rect.top - height - 6);
  }
  let left = rect.left;
  if (left + width > window.innerWidth - 8) {
    left = window.innerWidth - width - 8;
  }
  pop.style.top = `${top}px`;
  pop.style.left = `${Math.max(8, left)}px`;
}

export function ganttViewTodo(tool: TodoBlockTool): HTMLElement {
  const board = document.createElement("div");
  board.className = "cdx-todo__gantt";
  if (tool.loading && !hasVisibleWorkTodo(tool)) {
    board.append(loadingStateTodo(tool));
    return board;
  }
  if (!tool.data.items.length) {
    board.append(emptyStateTodo(tool, t("todo.ganttEmpty")));
    return board;
  }
  if (!tool.ganttYear) {
    const now = new Date();
    tool.ganttYear = now.getFullYear();
    tool.ganttMonth = now.getMonth() + 1;
  }

  const head = document.createElement("div");
  head.className = "cdx-todo__gantt-head";
  const prev = document.createElement("button");
  prev.type = "button";
  prev.className = "cdx-todo__gantt-nav";
  prev.textContent = "‹";
  prev.setAttribute("aria-label", t("todo.prevMonth"));
  prev.addEventListener("click", () => shiftGanttTodo(tool, -1));
  const title = document.createElement("div");
  title.className = "cdx-todo__gantt-title";
  title.textContent = t("todo.month", { year: tool.ganttYear, month: tool.ganttMonth });
  const next = document.createElement("button");
  next.type = "button";
  next.className = "cdx-todo__gantt-nav";
  next.textContent = "›";
  next.setAttribute("aria-label", t("todo.nextMonth"));
  next.addEventListener("click", () => shiftGanttTodo(tool, 1));
  const today = document.createElement("button");
  today.type = "button";
  today.className = "cdx-todo__gantt-today";
  today.textContent = t("todo.today");
  today.addEventListener("click", () => {
    const now = new Date();
    tool.ganttYear = now.getFullYear();
    tool.ganttMonth = now.getMonth() + 1;
    tool.ganttExpanded = false;
    paintTodo(tool);
  });
  head.append(prev, title, next, today);

  const weekdays = document.createElement("div");
  weekdays.className = "cdx-todo__gantt-weekdays";
  const names = t("todo.weekdays").split(",");
  const labels = names.length === 7 ? [names[6], ...names.slice(0, 6)] : names;
  for (const name of labels) {
    const cell = document.createElement("span");
    cell.textContent = name;
    weekdays.append(cell);
  }

  const grid = document.createElement("div");
  grid.className = "cdx-todo__gantt-grid";
  for (const week of monthWeeks(tool.ganttYear, tool.ganttMonth)) {
    grid.append(ganttWeekTodo(tool, week));
  }

  board.append(head, weekdays, grid);
  const hidden = Math.max(0, monthGanttItemsTodo(tool).length - 3);
  if (hidden > 0) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "cdx-todo__gantt-more";
    more.textContent = tool.ganttExpanded ? t("todo.ganttLess") : t("todo.ganttMore", { count: hidden });
    more.addEventListener("click", () => {
      tool.ganttExpanded = !tool.ganttExpanded;
      paintTodo(tool);
    });
    board.append(more);
  }
  return board;
}

export function monthGanttItemsTodo(tool: TodoBlockTool): TodoItem[] {
  const monthStart = utcDay(isoFromDate(new Date(tool.ganttYear, tool.ganttMonth - 1, 1)));
  const monthEnd = utcDay(isoFromDate(new Date(tool.ganttYear, tool.ganttMonth, 0)));
  const today = todayIso();
  return tool.data.items.filter((item) => {
    const startIso = item.start || today;
    const endIso = item.end || today;
    const start = Math.min(utcDay(startIso), utcDay(endIso));
    const end = Math.max(utcDay(startIso), utcDay(endIso));
    return end >= monthStart && start <= monthEnd;
  });
}

export function visibleGanttItemsTodo(tool: TodoBlockTool): TodoItem[] {
  const items = monthGanttItemsTodo(tool);
  if (tool.ganttExpanded || items.length <= 3) {
    return items;
  }
  return items.slice(0, 3);
}

export function shiftGanttTodo(tool: TodoBlockTool, amount: number) {
  const next = new Date(tool.ganttYear, tool.ganttMonth - 1 + amount, 1);
  tool.ganttYear = next.getFullYear();
  tool.ganttMonth = next.getMonth() + 1;
  tool.ganttExpanded = false;
  paintTodo(tool);
}

export function ganttWeekTodo(tool: TodoBlockTool, week: Date[]): HTMLElement {
  const row = document.createElement("div");
  row.className = "cdx-todo__gantt-week";
  const today = todayIso();
  week.forEach((date, index) => {
    const iso = isoFromDate(date);
    const cell = document.createElement("div");
    cell.className = "cdx-todo__gantt-day";
    cell.style.gridColumn = String(index + 1);
    if (date.getMonth() !== tool.ganttMonth - 1) {
      cell.classList.add("is-out");
    }
    if (index === 0 || index === 6) {
      cell.classList.add("is-weekend");
    }
    const num = document.createElement("span");
    num.className = "cdx-todo__gantt-num";
    num.textContent = String(date.getDate());
    if (iso === today) {
      num.classList.add("is-today");
    }
    cell.append(num);
    row.append(cell);
  });

  const weekStart = utcDay(isoFromDate(week[0]));
  const weekEnd = utcDay(isoFromDate(week[6]));
  const segments: GanttSegment[] = [];
  for (const item of visibleGanttItemsTodo(tool)) {
    const startIso = item.start || today;
    const endIso = item.end || today;
    const start = Math.min(utcDay(startIso), utcDay(endIso));
    const end = Math.max(utcDay(startIso), utcDay(endIso));
    if (end < weekStart || start > weekEnd) {
      continue;
    }
    const visibleStart = Math.max(start, weekStart);
    const visibleEnd = Math.min(end, weekEnd);
    const shown = displayStatus(item, tool.data.notify);
    const overdue = !isEnded(item.status) && Boolean(item.end) && item.end < today;
    segments.push({
      name: item.text.trim() || t("todo.placeholder"),
      status: shown,
      overdue,
      startCol: (visibleStart - weekStart) / DAY + 1,
      endCol: (visibleEnd - weekStart) / DAY + 1,
      from: visibleStart === start,
      to: visibleEnd === end,
    });
  }
  const packed = packGantt(segments);
  for (const { segment, lane } of packed) {
    const bar = document.createElement("div");
    const statusClass =
      segment.status === "in_progress"
        ? "is-progress"
        : segment.status === "done"
          ? "is-done"
          : segment.status === "cancelled"
            ? "is-cancelled"
            : "is-pending";
    bar.className = `cdx-todo__gantt-chip ${statusClass}${segment.overdue ? " is-overdue" : ""}${segment.from ? " is-from" : ""}${segment.to ? " is-to" : ""}`;
    bar.style.gridColumn = `${segment.startCol} / ${segment.endCol + 1}`;
    bar.style.gridRow = String(lane + 2);
    bar.textContent = segment.name;
    bar.title = `${segment.name} · ${statusLabel(segment.status)}${segment.overdue ? ` · ${t("todo.overdue")}` : ""}`;
    row.append(bar);
  }
  return row;
}

export function footerTodo(tool: TodoBlockTool): HTMLElement {
  const foot = document.createElement("div");
  foot.className = "cdx-todo__foot";
  const add = document.createElement("button");
  add.type = "button";
  add.className = "cdx-todo__add";
  add.hidden = tool.readOnly;
  const addIcon = document.createElement("span");
  addIcon.className = "cdx-todo__add-icon";
  addIcon.innerHTML = ADD_ICON;
  addIcon.setAttribute("aria-hidden", "true");
  const addLabel = document.createElement("span");
  addLabel.textContent = t("todo.add");
  add.append(addIcon, addLabel);
  add.addEventListener("click", () => openCreateDetailTodo(tool, tool.data.items.at(-1)?.id));

  const views = document.createElement("div");
  views.className = "cdx-todo__views";
  views.append(viewButtonTodo(tool, false, LIST_ICON, t("todo.list")), viewButtonTodo(tool, true, GANTT_ICON, t("todo.gantt")));

  foot.append(add, views);
  return foot;
}

export function viewButtonTodo(tool: TodoBlockTool, gantt: boolean, icon: string, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `cdx-todo__view${tool.gantt === gantt ? " is-active" : ""}`;
  button.innerHTML = icon;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-pressed", tool.gantt === gantt ? "true" : "false");
  button.addEventListener("click", () => {
    if (tool.gantt === gantt) {
      return;
    }
    tool.gantt = gantt;
    paintTodo(tool);
  });
  return button;
}

export function openCreateDetailTodo(tool: TodoBlockTool, _afterId: string | undefined) {
  if (tool.readOnly) {
    return;
  }
  if (!tool.onOpenDetail) {
    insertBlankTodo(tool, _afterId);
    return;
  }
  tool.onOpenDetail({
    creating: true,
    pageId: tool.getPageId(),
    draft: { title: "", content: "" },
    onSubmit: async ({ title, content }) => {
      const session = loadSession();
      const pageId = tool.getPageId().trim();
      if (!session || !pageId) {
        throw new Error(t("notify.actionFailed"));
      }
      const draft: TodoItem = {
        ...blankItem(),
        text: title.trim(),
        ...(content.trim() ? { content: content.trim() } : {}),
      };
      const listId = (tool.data.listId || (await readyListIdTodo(tool))).trim();
      const payload = upsertPayload(draft, pageId, listId, tool.data.notify);
      if (!payload) {
        throw new Error(t("notify.actionFailed"));
      }
      const created = await createTodo(session, payload);
      tool.tab = "pending";
      tool.gantt = false;
      tool.pendingScrollId = created.id;
      tool.commit();
    },
  });
}

export function openEditDetailTodo(tool: TodoBlockTool, item: TodoItem) {
  if (tool.readOnly) {
    return;
  }
  if (!tool.onOpenDetail) {
    return;
  }
  tool.onOpenDetail({
    creating: false,
    pageId: tool.getPageId(),
    draft: {
      title: item.text,
      content: item.content ?? "",
      status: displayStatus(item, tool.data.notify),
      start: item.start,
      end: item.end,
    },
    onStatus: async (status) => {
      item.status = status;
      tool.tab = status === "in_progress" ? "in_progress" : status === "pending" ? "pending" : "ended";
      tool.commit();
      await syncRemoteTodosTodo(tool);
      paintTodo(tool);
    },
    onSubmit: async ({ title, content }) => {
      const session = loadSession();
      const pageId = tool.getPageId().trim();
      const listId = (tool.data.listId || (await readyListIdTodo(tool))).trim();
      const remoteId = item.remoteId;
      if (!session || !pageId || !listId || !remoteId) {
        throw new Error(t("notify.actionFailed"));
      }
      const payload = upsertPayload(
        { ...item, text: title.trim(), content: content.trim() || undefined },
        pageId,
        listId,
        tool.data.notify,
      );
      if (!payload) {
        throw new Error(t("notify.actionFailed"));
      }
      await updateTodoMergingData(session, remoteId, payload);
      tool.commit();
    },
  });
}

export function insertBlankTodo(tool: TodoBlockTool, id: string | undefined) {
  const item = blankItem();
  const index = id ? tool.data.items.findIndex((entry) => entry.id === id) : -1;
  tool.data.items.splice(index + 1, 0, item);
  tool.tab = "pending";
  tool.gantt = false;
  tool.pendingScrollId = item.id;
  tool.commit();
  paintTodo(tool);
  tool.wrapper.querySelector<HTMLInputElement>(`[data-todo-focus="${CSS.escape(item.id)}"]`)?.focus({ preventScroll: true });
}

export function insertAfterTodo(tool: TodoBlockTool, id: string | undefined) {
  openCreateDetailTodo(tool, id);
}

export function deleteBlockTodo(tool: TodoBlockTool) {
  if (tool.readOnly) {
    return;
  }
  try {
    const current = tool.api.blocks.getCurrentBlockIndex();
    const index = current >= 0 ? current : tool.block ? tool.api.blocks.getBlockIndex(tool.block.id) : -1;
    if (index < 0) {
      return;
    }
    tool.api.blocks.delete(index);
    // 删掉之后原来的 index 位置是后一块，光标要给到 index - 1（也就是上一块）
    tool.api.caret.setToBlock(Math.max(0, index - 1), "end");
  } catch {
    /* 编辑器状态异常时就不删了，留在原地更安全 */
  }
}

export function removeItemTodo(tool: TodoBlockTool, id: string) {
  const index = tool.data.items.findIndex((item) => item.id === id);
  if (index < 0) {
    return;
  }
  const item = tool.data.items[index];
  const previous = tool.data.items[index - 1];
  tool.data.items.splice(index, 1);
  tool.notice = "";
  tool.commit();
  paintTodo(tool);
  if (previous) {
    tool.wrapper
      .querySelector<HTMLInputElement>(`[data-todo-focus="${CSS.escape(previous.id)}"]`)
      ?.focus({ preventScroll: true });
  }
  const session = loadSession();
  const remoteId = item.remoteId;
  if (!session || !remoteId) return;
  void deleteTodo(session, remoteId).catch((err) => {
    console.warn("[todo-delete]", err);
    if (!tool.wrapper.isConnected) return;
    // 列表缓存可能已经把它补到了末尾，统一放回原来的位置
    const others = tool.data.items.filter((entry) => entry.id !== item.id && entry.remoteId !== remoteId);
    others.splice(Math.min(index, others.length), 0, item);
    tool.data.items = others;
    tool.notice = t("todo.removeFailed", { name: item.text.trim(), error: err instanceof Error ? err.message : "" }).trim();
    tool.commit();
    paintTodo(tool);
  });
}


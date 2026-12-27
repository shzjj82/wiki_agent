import type { API, BlockAPI, BlockTool, BlockToolConstructorOptions } from "@editorjs/editorjs";
import { t } from "@/i18n";
import { cachedListTasks } from "@/store/notifyStore";
import { menuIcons } from "../format/menuIcons";
import {
  applyListTasksTodo,
  bootListTodo,
  hasVisibleWorkTodo,
  mergeRemoteItemsTodo,
  readyListIdTodo,
  shouldShowLoadingTodo,
  syncRemoteTodosTodo,
  watchPageTodo,
} from "./todo/sync";
import {
  applyStatusTodo,
  calNavTodo,
  closeCalendarTodo,
  closeStatusMenuTodo,
  dateRangeTodo,
  deleteBlockTodo,
  emptyStateTodo,
  emptyTabMessageTodo,
  finishItemTodo,
  flowButtonTodo,
  footerTodo,
  ganttViewTodo,
  ganttWeekTodo,
  headerTodo,
  insertAfterTodo,
  insertBlankTodo,
  itemRowTodo,
  listViewTodo,
  loadingStateTodo,
  lockToGanttHeightTodo,
  monthGanttItemsTodo,
  monthPanelTodo,
  notifyControlTodo,
  openCalendarTodo,
  openCreateDetailTodo,
  openEditDetailTodo,
  openStatusMenuTodo,
  paintTodo,
  placeCalendarTodo,
  placeStatusMenuTodo,
  removeItemTodo,
  revealPendingItemTodo,
  scheduleGanttHeightTodo,
  shiftGanttTodo,
  tabButtonTodo,
  tabsTodo,
  viewButtonTodo,
  visibleGanttItemsTodo,
  visibleItemsTodo,
} from "./todo/view";
import {
  blankItem,
  normalize,
  type Tab,
  type TodoData,
  type TodoBlockDetailRequest,
  type TodoItem,
  type TodoStatus,
} from "./todo/model";

export type { TodoBlockDetailRequest, TodoData, TodoItem, TodoStatus } from "./todo/model";

/** 待办块：未开始/进行中/已完成/已终止、起止日期、整块通知，以及列表/甘特图页签。 */
export class TodoBlockTool implements BlockTool {
  static get toolbox() {
    return { title: "Todo · todo", icon: menuIcons.todo };
  }

  static get isReadOnlySupported() {
    return true;
  }

  /** 让待办和正文/标题/列表/引用可以互相转换：导出每行的文字，导入时一行变一条 */
  static get conversionConfig() {
    return {
      export: (data: TodoData): string =>
        normalize(data)
          .items.map((item) => item.text.trim())
          .filter(Boolean)
          .join("\n"),
      import: (text: string): TodoData => {
        const lines = String(text ?? "")
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);
        return {
          notify: false,
          items: (lines.length ? lines : [""]).map((line) => ({ ...blankItem(), text: line })),
        };
      },
    };
  }

  data: TodoData & { items: TodoItem[] };
  readOnly: boolean;
  api: API;
  block?: BlockAPI;
  wrapper = document.createElement("div");
  tab: Tab = "pending";
  gantt = false;
  ganttExpanded = false;
  ganttYear = 0;
  ganttMonth = 0;
  pendingScrollId: string | null = null;
  /** 操作失败时显示在列表下方，下一次操作成功后清掉 */
  notice = "";
  calendar: HTMLDivElement | null = null;
  calendarAnchor: HTMLElement | null = null;
  statusMenu: HTMLDivElement | null = null;
  statusMenuAnchor: HTMLElement | null = null;
  leaveTimers: number[] = [];
  heightFrame = 0;
  syncing = false;
  booting = false;
  /** 远端任务还没回到块里时，用加载态代替空列表 */
  loading = false;
  listLoaded = false;
  listReady: Promise<string> | null = null;
  watchedPage = "";
  stopWatch: (() => void) | null = null;
  getPageId: () => string;
  onOpenDetail?: (request: TodoBlockDetailRequest) => void;
  confirmRemove?: (name: string) => Promise<boolean>;

  constructor({ data, readOnly, block, api, config }: BlockToolConstructorOptions<TodoData>) {
    this.data = normalize(data);
    this.readOnly = Boolean(readOnly);
    this.block = block;
    this.api = api;
    const conf = config as
      | {
          getPageId?: () => string;
          onOpenDetail?: (request: TodoBlockDetailRequest) => void;
          confirmRemove?: (name: string) => Promise<boolean>;
        }
      | undefined;
    this.getPageId = typeof conf?.getPageId === "function" ? conf.getPageId : () => "";
    this.onOpenDetail = typeof conf?.onOpenDetail === "function" ? conf.onOpenDetail : undefined;
    this.confirmRemove = typeof conf?.confirmRemove === "function" ? conf.confirmRemove : undefined;
    this.wrapper.className = "cdx-todo";
    this.wrapper.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === "Backspace") {
        // 一直吞掉会让 Editor.js 以为这个块永远非空，待办块就再也删不掉
        event.stopPropagation();
      }
      // 一条待办都没有时（空状态），退格 = 删掉整个待办块
      if (event.key === "Backspace" && this.data.items.length === 0) {
        event.preventDefault();
        this.deleteBlock();
      }
    });
  }

  render() {
    try {
      if (this.data.listId && cachedListTasks(this.data.listId).length) {
        this.mergeRemoteItems();
      }
      if (this.shouldShowLoading()) this.loading = true;
      this.paint();
    } catch (err) {
      console.warn("[todo-render]", err);
      this.wrapper.replaceChildren();
      this.wrapper.className = "cdx-todo";
      const fallback = document.createElement("div");
      fallback.className = "cdx-todo__list";
      fallback.append(this.emptyState(t("todo.emptyPending")));
      this.wrapper.append(this.header(), fallback, this.footer());
    }
    // 勿在 render 同步里 dispatchChange：Editor.js 会当成块渲染失败
    this.watchPage();
    return this.wrapper;
  }

  save(): TodoData {
    const ids = [...new Set(this.data.items.map((item) => item.remoteId).filter((id): id is string => Boolean(id)))];
    const pending = this.data.items
      .filter((item) => item.text.trim() && !item.remoteId)
      .map((item) => ({
        id: item.id,
        text: item.text.trim(),
        status: item.status,
        start: item.start,
        end: item.end,
        ...(item.content?.trim() ? { content: item.content.trim() } : {}),
      }));
    return {
      notify: this.data.notify,
      ...(this.data.listId ? { listId: this.data.listId } : {}),
      ids,
      ...(pending.length ? { items: pending } : {}),
    };
  }

  destroy() {
    this.stopWatch?.();
    this.stopWatch = null;
    this.closeCalendar();
    this.closeStatusMenu();
    for (const timer of this.leaveTimers) {
      window.clearTimeout(timer);
    }
    this.leaveTimers = [];
    if (this.heightFrame) {
      window.cancelAnimationFrame(this.heightFrame);
      this.heightFrame = 0;
    }
  }

  commit() {
    this.block?.dispatchChange?.();
  }

  /** 打开待办块：没有列表就向服务端申请，再只拉取这份列表里的任务 */
  watchPage() {
    return watchPageTodo(this);
  }

  readyListId(): Promise<string> {
    return readyListIdTodo(this);
  }

  /** 打开文档时会先放一条没有正文的占位。它不是真实任务 */
  hasVisibleWork(): boolean {
    return hasVisibleWorkTodo(this);
  }

  /** 已登录且这份列表还没拉过：先显示加载，而不是那条空数据 */
  shouldShowLoading(): boolean {
    return shouldShowLoadingTodo(this);
  }

  mergeRemoteItems() {
    return mergeRemoteItemsTodo(this);
  }

  applyListTasks() {
    return applyListTasksTodo(this);
  }

  async bootList(): Promise<string> {
    return bootListTodo(this);
  }

  /** 把用户确认过的状态、正文和时间提交到所属列表。时间只用于通知，不改状态 */
  async syncRemoteTodos() {
    return syncRemoteTodosTodo(this);
  }

  visibleItems(): TodoItem[] {
    return visibleItemsTodo(this);
  }

  emptyTabMessage(): string {
    return emptyTabMessageTodo(this);
  }

  paint() {
    return paintTodo(this);
  }

  scheduleGanttHeight(body: HTMLElement) {
    return scheduleGanttHeightTodo(this, body);
  }

  lockToGanttHeight(body: HTMLElement) {
    return lockToGanttHeightTodo(this, body);
  }

  revealPendingItem() {
    return revealPendingItemTodo(this);
  }

  header(): HTMLElement {
    return headerTodo(this);
  }

  tabs(): HTMLElement {
    return tabsTodo(this);
  }

  tabButton(tab: Tab, label: string): HTMLButtonElement {
    return tabButtonTodo(this, tab, label);
  }

  notifyControl(): HTMLButtonElement {
    return notifyControlTodo(this);
  }

  listView(): HTMLElement {
    return listViewTodo(this);
  }

  emptyState(message: string): HTMLElement {
    return emptyStateTodo(this, message);
  }

  loadingState(): HTMLElement {
    return loadingStateTodo(this);
  }

  itemRow(item: TodoItem): HTMLElement {
    return itemRowTodo(this, item);
  }

  /** 右上角：主按钮是下一状态，箭头里可以改成任意状态 */
  flowButton(item: TodoItem, row: HTMLElement, check: HTMLButtonElement): HTMLElement | null {
    return flowButtonTodo(this, item, row, check);
  }

  applyStatus(item: TodoItem, status: TodoStatus, row: HTMLElement, check: HTMLButtonElement) {
    return applyStatusTodo(this, item, status, row, check);
  }

  openStatusMenu(anchor: HTMLElement, item: TodoItem, row: HTMLElement, check: HTMLButtonElement) {
    return openStatusMenuTodo(this, anchor, item, row, check);
  }

  placeStatusMenu(menu: HTMLElement, anchor: HTMLElement) {
    return placeStatusMenuTodo(this, menu, anchor);
  }

  onStatusPointer = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (this.statusMenu?.contains(target) || this.statusMenuAnchor?.contains(target)) return;
    this.closeStatusMenu();
  };

  onStatusKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    this.closeStatusMenu();
  };

  closeStatusMenu() {
    return closeStatusMenuTodo(this);
  }

  finishItem(item: TodoItem, row: HTMLElement, check: HTMLButtonElement) {
    return finishItemTodo(this, item, row, check);
  }

  dateRange(item: TodoItem): HTMLButtonElement {
    return dateRangeTodo(this, item);
  }

  onCalendarPointer = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Node)) {
      return;
    }
    if (this.calendar?.contains(target) || this.calendarAnchor?.contains(target)) {
      return;
    }
    this.closeCalendar();
  };

  onCalendarKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") {
      return;
    }
    event.stopPropagation();
    this.closeCalendar();
  };

  onCalendarClose: (() => void) | null = null;

  closeCalendar() {
    return closeCalendarTodo(this);
  }

  openCalendar(anchor: HTMLElement, item: TodoItem) {
    return openCalendarTodo(this, anchor, item);
  }

  monthPanel(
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
    return monthPanelTodo(this, year, month, leading, shift, onHover, onPick, draftStart, draftEnd, hoverIso, picking);
  }

  calNav(label: string, aria: string, onClick: () => void): HTMLButtonElement {
    return calNavTodo(this, label, aria, onClick);
  }

  placeCalendar(pop: HTMLElement, anchor: HTMLElement) {
    return placeCalendarTodo(this, pop, anchor);
  }

  ganttView(): HTMLElement {
    return ganttViewTodo(this);
  }

  monthGanttItems(): TodoItem[] {
    return monthGanttItemsTodo(this);
  }

  visibleGanttItems(): TodoItem[] {
    return visibleGanttItemsTodo(this);
  }

  shiftGantt(amount: number) {
    return shiftGanttTodo(this, amount);
  }

  ganttWeek(week: Date[]): HTMLElement {
    return ganttWeekTodo(this, week);
  }

  footer(): HTMLElement {
    return footerTodo(this);
  }

  viewButton(gantt: boolean, icon: string, label: string): HTMLButtonElement {
    return viewButtonTodo(this, gantt, icon, label);
  }

  openCreateDetail(_afterId: string | undefined) {
    return openCreateDetailTodo(this, _afterId);
  }

  openEditDetail(item: TodoItem) {
    return openEditDetailTodo(this, item);
  }

  insertBlank(id: string | undefined) {
    return insertBlankTodo(this, id);
  }

  insertAfter(id: string | undefined) {
    return insertAfterTodo(this, id);
  }

  /** 整块待办删掉，光标落到上一块（最后一条清空后再退格就是这个意图） */
  deleteBlock() {
    return deleteBlockTodo(this);
  }

  removeItem(id: string) {
    return removeItemTodo(this, id);
  }
}

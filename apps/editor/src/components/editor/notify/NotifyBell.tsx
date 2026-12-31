import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { SoftScrollbar } from "@/components/shared/soft-scrollbar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import {
  cachedTodoTasks,
  loadMoreNotices,
  loadNotifySnapshot,
  refreshUnreadNoticeCount,
  markAllNoticesRead,
  markNoticeRead,
  pageIdFromNotice,
  peekNotifySnapshot,
  subscribeNotifySnapshot,
  subscribeTodoTasks,
  type NotifyNotice,
  type NotifySnapshot,
  type NotifyTodo,
} from "@/store/notifyStore";
import { retainNotifySocket } from "@/store/notifySocket";
import type { RemoteSession } from "@/store/remoteStore";
import { TodoDetailDialog, type TodoDetailTarget } from "@/components/editor/todo";
import { NoticeList } from "./notice-list";
import { TodoList } from "./todo-list";
import { todoDue } from "./time";

type Tab = "unread" | "read" | "todos";

/** 列表视口 = 4 卡 + 3 间距(space-y-1.5) + 内边距(p-2) */
const NOTIFY_LIST_H = "h-[calc(4*4.5rem+3*0.375rem+1rem)]";

type Props = {
  session: RemoteSession | null;
  className?: string;
  onWriteTodo?: (todo: NotifyTodo) => void | Promise<void>;
  onOpenPage?: (pageId: string) => void | Promise<void>;
};

export function NotifyBell({ session, className, onWriteTodo, onOpenPage }: Props) {
  const { t, i18n } = useTranslation();
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  openRef.current = open;
  const [tab, setTab] = useState<Tab>("unread");
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<NotifySnapshot | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TodoDetailTarget | null>(null);

  const refresh = useCallback(async (list?: boolean) => {
    if (!session) {
      setSnapshot(null);
      return;
    }
    const showList = list ?? openRef.current;
    try {
      if (showList) {
        setSnapshot(await loadNotifySnapshot(session));
      } else {
        await refreshUnreadNoticeCount(session);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("notify.loadFailed"));
    }
  }, [session, t]);

  useEffect(() => {
    if (!session) {
      setSnapshot(null);
      return;
    }
    void refreshUnreadNoticeCount(session).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : t("notify.loadFailed"));
    });
    const stopLive = subscribeNotifySnapshot(() => {
      const next = peekNotifySnapshot();
      if (next) setSnapshot(next);
    });
    const stopTasks = subscribeTodoTasks(() => {
      setSnapshot((prev) => (prev ? { ...prev, todos: cachedTodoTasks() } : prev));
    });
    const stopSocket = retainNotifySocket(session, (event) => {
      if (event.type !== "event" || event.kind === "document") return;
      if (event.kind === "notice" && event.action === "created") {
        setTab("unread");
      }
      if (event.kind === "todo" && event.action === "created") {
        setTab("todos");
      }
      if (openRef.current) {
        void loadNotifySnapshot(session);
      } else {
        void refreshUnreadNoticeCount(session);
      }
    });
    return () => {
      stopLive();
      stopTasks();
      stopSocket();
    };
  }, [session, t]);

  useEffect(() => {
    if (!open || !session) return;
    void loadNotifySnapshot(session).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : t("notify.loadFailed"));
    });
  }, [open, session, t]);

  if (!session) {
    return null;
  }
  const activeSession = session;

  const openTodos = snapshot?.openTodoCount ?? 0;
  const unread = snapshot?.unreadNoticeCount ?? 0;
  const todos = snapshot?.todos ?? [];
  const unreadNotices = snapshot?.notices ?? [];
  const readNotices = snapshot?.readNotices ?? [];
  const moreNotices =
    tab === "unread"
      ? (snapshot?.noticeTotal ?? 0) > unreadNotices.length
      : tab === "read" && (snapshot?.readTotal ?? 0) > readNotices.length;
  const noticeRows = tab === "unread" ? unreadNotices.length > 0 : tab === "read" ? readNotices.length > 0 : false;

  async function onWrite(todo: NotifyTodo) {
    if (!onWriteTodo) {
      return;
    }
    setBusyId(`write:${todo.id}`);
    try {
      await onWriteTodo(todo);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("notify.actionFailed"));
    } finally {
      setBusyId(null);
    }
  }

  async function onOpenNotice(notice: NotifyNotice, markRead: boolean) {
    setBusyId(notice.id);
    try {
      if (markRead) {
        await markNoticeRead(activeSession, notice.id);
      }
      const pageId = pageIdFromNotice(notice);
      if (pageId && onOpenPage) {
        await onOpenPage(pageId);
        openRef.current = false;
        setOpen(false);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("notify.actionFailed"));
    } finally {
      setBusyId(null);
    }
  }

  async function onReadAll() {
    setBusyId("all");
    try {
      await markAllNoticesRead(activeSession);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("notify.actionFailed"));
    } finally {
      setBusyId(null);
    }
  }

  async function onMore() {
    setBusyId("more");
    try {
      await loadMoreNotices(activeSession, tab === "unread");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("notify.loadFailed"));
    } finally {
      setBusyId(null);
    }
  }

  function openDetail(todo: NotifyTodo) {
    setDetail({ mode: "edit", todo });
    setOpen(false);
  }

  function patchTodoInSnapshot(next: NotifyTodo) {
    setSnapshot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        todos: prev.todos.map((item) => (item.id === next.id ? { ...item, ...next } : item)),
      };
    });
    setDetail((prev) => (prev?.mode === "edit" && prev.todo.id === next.id ? { mode: "edit", todo: { ...prev.todo, ...next } } : prev));
  }

  const trigger = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn("relative shrink-0 text-muted-foreground", className)}
      aria-label={t("notify.title")}
      onClick={isMobile ? () => setOpen(true) : undefined}
    >
      <Bell size={16} />
      {unread > 0 ? (
        <span aria-hidden className="notify-bell-dot absolute top-1 right-1 size-1.5 rounded-full bg-red-500" />
      ) : null}
    </Button>
  );

  const panel = (
    <>
      <div className="border-border/50 flex shrink-0 items-center gap-1 border-b px-3 pt-1">
        <LineTab active={tab === "unread"} count={unread} onClick={() => setTab("unread")}>
          {t("notify.unread")}
        </LineTab>
        <LineTab active={tab === "read"} onClick={() => setTab("read")}>
          {t("notify.read")}
        </LineTab>
        <LineTab active={tab === "todos"} count={openTodos} onClick={() => setTab("todos")}>
          {t("notify.todos")}
        </LineTab>
        {tab === "unread" && unread > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="text-muted-foreground ml-auto h-7 shrink-0 px-2 text-[11px]"
            disabled={busyId === "all"}
            onClick={() => void onReadAll()}
          >
            {t("notify.readAll")}
          </Button>
        ) : null}
      </div>
      {error ? <div className="shrink-0 px-3 py-2 text-xs text-destructive">{error}</div> : null}
      <SoftScrollbar
        key={tab}
        className={cn(NOTIFY_LIST_H, noticeRows ? "bg-background" : "bg-muted/30")}
        contentClassName={cn("min-h-full", noticeRows ? "" : "space-y-1.5 p-2")}
      >
        {tab === "todos" ? (
          <TodoList todos={todos} locale={i18n.language} onOpen={openDetail} />
        ) : tab === "unread" ? (
          <NoticeList
            notices={unreadNotices}
            busyId={busyId}
            locale={i18n.language}
            emptyKind="unread"
            empty={t("notify.emptyUnread")}
            unread
            onOpen={(notice) => void onOpenNotice(notice, true)}
          />
        ) : (
          <NoticeList
            notices={readNotices}
            busyId={busyId}
            locale={i18n.language}
            emptyKind="read"
            empty={t("notify.emptyRead")}
            unread={false}
            onOpen={(notice) => void onOpenNotice(notice, false)}
          />
        )}
        {moreNotices && noticeRows ? (
          <Button type="button" variant="ghost" size="sm" className="w-full text-xs text-muted-foreground" disabled={busyId === "more"} onClick={() => void onMore()}>
            {t("notify.loadMore")}
          </Button>
        ) : null}
      </SoftScrollbar>
    </>
  );

  return (
    <>
      {isMobile ? (
        <>
          {trigger}
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent
              className={cn(
                "fixed inset-x-0 bottom-0 top-auto left-0 z-50 flex w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-2xl rounded-b-none p-0 shadow-[0_-12px_40px_rgb(0_0_0/0.16)]",
                "pb-[env(safe-area-inset-bottom,0px)]",
                "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom duration-200",
              )}
            >
              <DialogTitle className="sr-only">{t("notify.title")}</DialogTitle>
              <div className="flex shrink-0 justify-center pt-2.5 pb-1" aria-hidden>
                <span className="h-1 w-10 rounded-full bg-muted-foreground/30" />
              </div>
              {panel}
            </DialogContent>
          </Dialog>
        </>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent
            side="top"
            align="end"
            className="flex w-[min(22.5rem,calc(100vw-1.5rem))] flex-col overflow-hidden p-0 origin-bottom-right duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none"
          >
            {panel}
          </PopoverContent>
        </Popover>
      )}

      <TodoDetailDialog
        session={activeSession}
        target={detail}
        dueLabel={detail?.mode === "edit" ? todoDue(detail.todo, i18n.language) : ""}
        onClose={() => setDetail(null)}
        onSaved={(todo) => {
          patchTodoInSnapshot(todo);
          void refresh();
        }}
        onDone={() => {
          setDetail(null);
          void refresh();
        }}
        onOpenPage={onWriteTodo ? (todo) => onWrite(todo) : undefined}
      />
    </>
  );
}

function LineTab({
  active,
  count,
  onClick,
  children,
}: {
  active: boolean;
  count?: number;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={cn(
        "relative flex h-9 shrink-0 items-center gap-1 px-2.5 text-[12px] transition-colors",
        active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
      onClick={onClick}
    >
      <span>{children}</span>
      {typeof count === "number" && count > 0 ? (
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] leading-none tabular-nums text-muted-foreground">
          {count}
        </span>
      ) : null}
      <span
        aria-hidden
        className={cn(
          "absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-foreground transition-opacity duration-200",
          active ? "opacity-100" : "opacity-0",
        )}
      />
    </button>
  );
}

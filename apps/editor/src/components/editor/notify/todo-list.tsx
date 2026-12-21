import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { fineTodoStatus, todoContentPreview, type NotifyTodo } from "@/store/notifyStore";
import { Empty } from "./empty";
import { todoDue, todoStatusKey } from "./time";

/** 单卡固定高 */
export const NOTIFY_CARD_H = "h-[4.5rem]";

export function TodoList({
  todos,
  locale,
  onOpen,
}: {
  todos: NotifyTodo[];
  locale: string;
  onOpen: (todo: NotifyTodo) => void;
}) {
  const { t } = useTranslation();
  if (todos.length === 0) {
    return <Empty kind="todos" label={t("notify.emptyTodos")} />;
  }
  return (
    <>
      {todos.map((todo, index) => {
        const due = todoDue(todo, locale);
        const inProgress = fineTodoStatus(todo) === "in_progress";
        const status = t(todoStatusKey(todo));
        const preview = todoContentPreview(todo);
        const title = todo.title.trim() || t("notify.untitled");
        return (
          <button
            key={todo.id}
            type="button"
            className={cn(
              NOTIFY_CARD_H,
              "group relative flex w-full flex-col overflow-hidden rounded-xl border bg-background pl-4 pr-3 pt-2.5 pb-2 text-left shadow-sm",
              "border-border/55 transition-[box-shadow,border-color] duration-200 ease-out",
              "hover:border-border hover:shadow-md",
              "focus-visible:border-foreground/30 focus-visible:outline-none",
              "motion-reduce:transition-none",
            )}
            style={{ animation: "notify-card-in 220ms ease-out backwards", animationDelay: `${Math.min(index, 6) * 35}ms` }}
            onClick={() => onOpen(todo)}
          >
            <span
              aria-hidden
              className={cn(
                "absolute inset-y-2.5 left-2 w-0.5 rounded-full",
                inProgress ? "bg-[#2f5fad]/80" : "bg-muted-foreground/25",
              )}
            />
            <span className="block truncate text-[13px] font-medium leading-5 tracking-tight text-foreground">{title}</span>
            {preview ? (
              <span className="mt-0.5 line-clamp-1 text-[11px] leading-4 text-muted-foreground">{preview}</span>
            ) : null}
            <span className="mt-auto flex items-center gap-2 pt-1.5">
              <span
                className={cn(
                  "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] leading-none",
                  inProgress ? "bg-[#e7f0ff] text-[#2f5fad]" : "bg-[#ebeae6] text-[#6f6e69]",
                )}
              >
                {status}
              </span>
              {due ? (
                <span className="ml-auto min-w-0 truncate text-right text-[10px] leading-none tabular-nums text-muted-foreground/85">
                  {due}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </>
  );
}

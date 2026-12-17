import { pageTarget } from "@/lib/locate/target";
import { bindTodoPage, pageIdFromTodo, rememberTodoPage, todoNeedsPageBind, type NotifyTodo } from "@/store/notifyStore";
import type { PageActionHost } from "./types";

export function bindPageTodo(host: PageActionHost) {
  host.writeTodoPage = async (todo: NotifyTodo) => {
    if (!host.session) {
      throw new Error(host.t("notify.actionFailed"));
    }
    host.setError("");
    let pageId = pageIdFromTodo(todo);
    if (!pageId && todo.data?.legacyWithoutPage) {
      pageId = host.pageRef.current?.id ?? null;
    }
    if (!pageId) {
      throw new Error(host.t("notify.pageMissing"));
    }
    if (todoNeedsPageBind(todo)) {
      await bindTodoPage(host.session, todo.id, pageId);
    }
    rememberTodoPage(todo.id, pageId);
    await host.locate(pageTarget(pageId));
  };
}

import {
  cachedListTasks,
  createTodo,
  ensureTodoList,
  loadListTasks,
  attachSavedTasks,
  rememberTodoPage,
  subscribeListTasks,
  syncTodoStatus,
  updateTodoMergingData,
} from "@/store/notifyStore";
import { loadSession } from "@/store/remoteStore";
import { todoToItem, upsertPayload } from "./model";
import { paintTodo } from "./view";
import type { TodoBlockTool } from "../TodoBlockTool";

export function watchPageTodo(tool: TodoBlockTool) {
  const pageId = tool.getPageId().trim();
  if (!pageId || tool.listReady) return;
  if (tool.data.listId && tool.watchedPage === tool.data.listId) return;
  tool.listReady = bootListTodo(tool);
}

export function readyListIdTodo(tool: TodoBlockTool): Promise<string> {
  if (tool.data.listId) return Promise.resolve(tool.data.listId);
  if (!tool.listReady) tool.listReady = bootListTodo(tool);
  return tool.listReady;
}

export function hasVisibleWorkTodo(tool: TodoBlockTool): boolean {
  return tool.data.items.some((item) => item.text.trim() || item.remoteId);
}

export function shouldShowLoadingTodo(tool: TodoBlockTool): boolean {
  if (tool.listLoaded || tool.loading) return false;
  const pageId = tool.getPageId().trim();
  if (!pageId || !loadSession()) return false;
  if (!tool.data.listId && tool.readOnly) return false;
  return !hasVisibleWorkTodo(tool);
}

export function mergeRemoteItemsTodo(tool: TodoBlockTool) {
  const listId = tool.data.listId;
  if (!listId) return;
  const remote = cachedListTasks(listId).map(todoToItem);
  const remoteIds = new Set(remote.map((item) => item.remoteId));
  const pending = tool.data.items.filter((item) => item.text.trim() && !item.remoteId && !remoteIds.has(item.id));
  tool.data.items = [...remote, ...pending];
}

export function applyListTasksTodo(tool: TodoBlockTool) {
  mergeRemoteItemsTodo(tool);
  if (tool.leaveTimers.length) return;
  paintTodo(tool);
}

export async function bootListTodo(tool: TodoBlockTool): Promise<string> {
  if (tool.booting) return tool.data.listId ?? "";
  const session = loadSession();
  const pageId = tool.getPageId().trim();
  if (!session || !pageId || (!tool.data.listId && tool.readOnly)) {
    tool.loading = false;
    tool.listLoaded = true;
    return "";
  }
  tool.booting = true;
  const savedIds = [
    ...(tool.data.ids ?? []),
    ...tool.data.items.map((item) => item.remoteId).filter((id): id is string => Boolean(id)),
  ];
  const unsynced = tool.data.items.filter((item) => item.text.trim() && !item.remoteId);
  try {
    const previousListId = tool.data.listId ?? "";
    const list = await ensureTodoList(session, pageId, previousListId);
    const listChanged = list.id !== previousListId;
    tool.data.listId = list.id;
    tool.stopWatch?.();
    tool.watchedPage = list.id;
    tool.stopWatch = subscribeListTasks(list.id, () => {
      if (!tool.wrapper.isConnected) return;
      applyListTasksTodo(tool);
    });
    // 列表 id 没变时正文也没变。这里再 commit 会把整篇文档 PUT 一遍，并连带去读父页面标题。
    if (!tool.readOnly && listChanged) tool.commit();
    await loadListTasks(session, pageId, list.id);
    await attachSavedTasks(session, pageId, list.id, savedIds, !tool.readOnly);
    if (tool.readOnly) return list.id;
    for (const item of unsynced) {
      const payload = upsertPayload(item, pageId, list.id, tool.data.notify);
      if (!payload) continue;
      try {
        const created = await createTodo(session, payload);
        if (item.status !== "pending") {
          await syncTodoStatus(session, created.id, item.status, payload);
        }
      } catch (err) {
        console.warn("[todo-migrate]", err);
        if (!tool.data.items.some((entry) => entry.id === item.id)) {
          tool.data.items.push(item);
          paintTodo(tool);
        }
      }
    }
    return list.id;
  } catch (err) {
    console.warn("[todo-list]", err);
    tool.listReady = null;
    return "";
  } finally {
    tool.booting = false;
    const wasLoading = tool.loading;
    tool.loading = false;
    tool.listLoaded = true;
    if (wasLoading && tool.wrapper.isConnected) paintTodo(tool);
  }
}

export async function syncRemoteTodosTodo(tool: TodoBlockTool) {
  if (tool.readOnly || tool.syncing) {
    return;
  }
  const session = loadSession();
  const pageId = tool.getPageId().trim();
  const listId = (tool.data.listId || (await readyListIdTodo(tool))).trim();
  if (!session || !pageId || !listId) {
    return;
  }
  tool.syncing = true;
  try {
    for (const item of [...tool.data.items]) {
      const payload = upsertPayload(item, pageId, listId, tool.data.notify);
      if (!payload) continue;
      try {
        if (item.remoteId) {
          await updateTodoMergingData(session, item.remoteId, payload);
          if (item.status !== "pending") {
            await syncTodoStatus(session, item.remoteId, item.status, payload);
          }
          rememberTodoPage(item.remoteId, pageId);
        } else {
          const created = await createTodo(session, payload);
          item.remoteId = created.id;
          item.id = created.id;
          if (item.status !== "pending") {
            await syncTodoStatus(session, created.id, item.status, payload);
          }
          rememberTodoPage(created.id, pageId);
        }
      } catch (err) {
        console.warn("[todo-sync]", err);
      }
    }
  } finally {
    tool.syncing = false;
  }
}


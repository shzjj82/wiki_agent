import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type EditorJS from "@editorjs/editorjs";
import { useTranslation } from "react-i18next";
import { useWorkspace } from "@/layouts/workspace/context";
import { trySaveEditor } from "@/lib/document/insertBlocks";
import { listRemote, loadRemote, type RemoteSession } from "@/store/remoteStore";
import { retainNotifySocket } from "@/store/notifySocket";
import { saveLocal, titleFromBody, type EditorPage, type PageNode } from "@/store/localStore";
import { sameDocument } from "@/lib/document/merge";
import { documentVersion, isNewerVersion } from "@/lib/document/version";
import { bindPageConflict } from "./page-actions/conflict";
import { bindPageExport } from "./page-actions/exportPage";
import { bindPageImportDrop } from "./page-actions/importDrop";
import { bindPageOpen } from "./page-actions/open";
import { bindPageRemoteChange } from "./page-actions/remoteChange";
import { bindPageSave } from "./page-actions/save";
import { bindPageTodo } from "./page-actions/todoBind";
import type { FileDeleteAsk, PageActionHost, PendingDrop, RemoteDocumentChange, SaveConflict, ViewingFile } from "./page-actions/types";

export type { RemoteDocumentChange, SaveConflict } from "./page-actions/types";

/** 团队文章没有输入时多久看一次远端 */
const PULL_MS = 20_000;

/**
 * 打开、保存、导入和拖放都围着同一篇文档转，收在这里，外壳只负责摆界面。
 * 导入、删除确认、附件预览这些只跟当前文档有关的状态也放在这里；
 * 登录、页面树、团队和提示条从 WorkspaceLayout 取。
 */
export function usePageActions({
  page,
  setPage,
  pageRef,
  draftDirtyRef,
  editorRef,
  editorReady,
  readOnlyRef,
  refreshLocal,
  refreshRemote,
}: {
  page: EditorPage | null;
  setPage: Dispatch<SetStateAction<EditorPage | null>>;
  pageRef: MutableRefObject<EditorPage | null>;
  draftDirtyRef: MutableRefObject<boolean>;
  editorRef: MutableRefObject<EditorJS | null>;
  editorReady: boolean;
  readOnlyRef: MutableRefObject<boolean>;
  refreshLocal: (selectId?: string | null, history?: "push" | "replace") => void;
  refreshRemote: (
    nextSession: RemoteSession,
    selectId?: string | null,
    history?: "push" | "replace",
  ) => Promise<{ page: EditorPage | null; nodes: PageNode[] } | null>;
}) {
  const { t } = useTranslation();
  const { session, sessionRef, nodes, setNodes, teams, activeTeamId, setActiveTeamId, setSidebarOpen, setError, setHint } = useWorkspace();
  const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [queuedDrop, setQueuedDrop] = useState<File[] | null>(null);
  const [viewing, setViewing] = useState<ViewingFile | null>(null);
  const [fileDeleteAsk, setFileDeleteAsk] = useState<FileDeleteAsk | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ text: string; nonce: number } | null>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const saveTimer = useRef(0);
  const baseRef = useRef<PageActionHost["baseRef"]["current"]>(null);
  /** 保存串行执行，后一次要拿前一次保存后的 base 做比较 */
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  /** 页面已不存在，避免每次回到窗口都再提交一次 */
  const giveUpRef = useRef(new Set<string>());
  /** 当前这个编辑器实例是为哪一篇建的。换页后、新编辑器就绪前，不能拿旧实例里的正文来合并。 */
  const editorPageRef = useRef<string | null>(null);
  const openSeqRef = useRef(0);
  const [conflict, setConflict] = useState<SaveConflict | null>(null);
  const [remoteChange, setRemoteChange] = useState<RemoteDocumentChange | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const conflictRef = useRef<SaveConflict | null>(null);
  const remoteChangeRef = useRef<RemoteDocumentChange | null>(null);
  const ignoredVersionRef = useRef<{ pageId: string; version: number } | null>(null);
  const selfVersionsRef = useRef(new Map<string, Set<number>>());
  const openPageRef = useRef<(id: string, history?: "push" | "replace" | "none") => Promise<void>>(async () => undefined);
  /** 这一页自动聚焦之后，编辑器保存出来的正文。离开失焦时再保存，和它对上就不 PUT。 */
  const focusedBodyRef = useRef<import("@myblog/shared").EditorJsDocument | null>(null);

  const host = {
    t,
    session,
    sessionRef,
    nodes,
    setNodes,
    teams,
    activeTeamId,
    setActiveTeamId,
    setSidebarOpen,
    setError,
    setHint,
    page,
    setPage,
    pageRef,
    draftDirtyRef,
    editorRef,
    editorReady,
    readOnlyRef,
    refreshLocal,
    refreshRemote,
    pendingDrop,
    setPendingDrop,
    importBusy,
    setImportOpen,
    setImportBusy,
    setQueuedDrop,
    viewing,
    setViewing,
    fileDeleteAsk,
    setFileDeleteAsk,
    pendingDeleteId,
    setPendingDeleteId,
    setReveal,
    setEditorEpoch,
    setRefreshing,
    setConflict,
    remoteChange,
    setRemoteChange,
    saveTimer,
    baseRef,
    saveChain,
    giveUpRef,
    editorPageRef,
    openSeqRef,
    refreshingRef,
    conflictRef,
    remoteChangeRef,
    ignoredVersionRef,
    selfVersionsRef,
    openPageRef,
    focusedBodyRef,
  } as PageActionHost;

  bindPageSave(host);
  bindPageRemoteChange(host);
  bindPageOpen(host);
  bindPageImportDrop(host);
  bindPageExport(host);
  bindPageConflict(host);
  bindPageTodo(host);

  useEffect(() => {
    if (page && session && !draftDirtyRef.current) {
      baseRef.current = {
        id: page.id,
        updatedAt: page.updatedAt,
        version: documentVersion(page),
        body: page.body,
      };
    }
    // draftDirtyRef 是 ref，只在 page 换了的时候看一眼
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, session]);

  /** 订阅服务端实时通知 WebSocket（与页头铃铛共用同一条连接），监听文档变更事件并比较时间戳版本 */
  const handleSocketEventRef = useRef(host.handleDocumentSocketEvent);
  handleSocketEventRef.current = host.handleDocumentSocketEvent;

  useEffect(() => {
    if (!session) {
      remoteChangeRef.current = null;
      setRemoteChange(null);
      ignoredVersionRef.current = null;
      return;
    }
    return retainNotifySocket(session, (event) => {
      if (event.type === "event" && event.kind === "document") {
        void handleSocketEventRef.current(event);
      }
    });
  }, [session]);

  useEffect(() => {
    editorPageRef.current = editorReady ? (pageRef.current?.id ?? null) : null;
  }, [editorReady, pageRef]);

  useEffect(() => {
    const editor = editorRef.current;
    const pageId = pageRef.current?.id;
    if (!editorReady || !editor || !pageId) {
      if (!editorReady) {
        focusedBodyRef.current = null;
      }
      return;
    }
    let cancel = false;
    void trySaveEditor(editor).then((raw) => {
      if (!raw || cancel || editorRef.current !== editor || pageRef.current?.id !== pageId || draftDirtyRef.current || focusedBodyRef.current) {
        return;
      }
      focusedBodyRef.current = raw;
      window.clearTimeout(saveTimer.current);
    });
    return () => {
      cancel = true;
    };
  }, [draftDirtyRef, editorReady, editorRef, pageRef]);

  const stashRef = useRef(host.stashPage);
  stashRef.current = host.stashPage;

  useEffect(() => {
    const persistLive = (next: EditorPage) => {
      try {
        if (!sessionRef.current) {
          saveLocal(next);
          return;
        }
        stashRef.current(next, true);
      } catch {
        // 页面正在被收起，写不进也保留内存里的这份
      }
    };
    const keep = () => {
      const next = pageRef.current;
      if (!next) {
        return;
      }
      if (draftDirtyRef.current) {
        persistLive(next);
      }
      const editor = editorRef.current;
      if (!editor || readOnlyRef.current) {
        return;
      }
      void trySaveEditor(editor).then((body) => {
        if (!body || pageRef.current?.id !== next.id) {
          return;
        }
        const live = { ...next, body, title: titleFromBody(body), updatedAt: pageRef.current.updatedAt };
        pageRef.current = { ...pageRef.current, body, title: live.title };
        if (draftDirtyRef.current || !sameDocument(body, next.body)) {
          draftDirtyRef.current = true;
          persistLive(pageRef.current);
        }
      });
    };
    const onHide = () => {
      if (document.hidden) {
        keep();
      }
    };
    window.addEventListener("pagehide", keep);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", keep);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [draftDirtyRef, editorRef, pageRef, readOnlyRef, sessionRef]);

  useEffect(() => {
    if (queuedDrop && editorReady && page) {
      setQueuedDrop(null);
      void host.dropFiles(queuedDrop, null);
    }
    // 只在编辑器就绪或换页后补插刚才排队的文件，不跟着手势函数重建。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedDrop, editorReady, page?.id]);

  /** Socket 断线重连或切回窗口时的兜底检查：发现远端时间戳版本更新时弹出文章变更提醒 */
  useEffect(() => {
    const id = page?.id;
    if (!session || !id) {
      return;
    }
    let busy = false;
    const pull = async (force = false) => {
      const base = baseRef.current;
      if (busy || document.hidden || conflictRef.current || remoteChangeRef.current) {
        return;
      }
      busy = true;
      try {
        const list = await listRemote(session).catch(() => null);
        if (list && !host.stale(session)) {
          setNodes(list);
        }
        if (base?.id !== id) {
          return;
        }
        if (!force && draftDirtyRef.current) {
          return;
        }
        if (!force && !readOnlyRef.current && document.activeElement?.closest(".notion-editor")) {
          return;
        }
        const latest = await loadRemote(session, id).catch(() => null);
        if (!latest || host.stale(session) || pageRef.current?.id !== id || baseRef.current !== base) {
          return;
        }
        const latestVersion = documentVersion(latest);
        if (!isNewerVersion(latestVersion, base.version)) {
          return;
        }
        if (sameDocument(latest.body, base.body)) {
          baseRef.current = { ...base, updatedAt: latest.updatedAt, version: latestVersion };
          return;
        }
        host.notifyRemoteChange({
          pageId: latest.id,
          action: "updated",
          title: latest.title || pageRef.current?.title || "",
          currentVersion: base.version,
          remoteVersion: latestVersion,
          remoteUpdatedAt: latest.updatedAt,
          hasLocalChanges: draftDirtyRef.current,
          latest,
        });
      } finally {
        busy = false;
      }
    };
    let queued = false;
    const onVisible = () => {
      if (document.hidden || queued) {
        return;
      }
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (!document.hidden) {
          void pull(true);
        }
      });
    };
    const timer = window.setInterval(() => void pull(), PULL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
    // 只跟着打开的文章走，其余都从 ref 取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, page?.id]);

  return {
    openPageRef,
    conflict,
    resolveConflict: host.resolveConflict,
    remoteChange,
    reloadRemoteChange: host.reloadRemoteChange,
    mergeRemoteChange: host.mergeRemoteChange,
    dismissRemoteChange: host.dismissRemoteChange,
    leaveDeletedPage: host.leaveDeletedPage,
    checkRemoteVersion: host.checkRemoteVersion,
    importState: { open: importOpen, busy: importBusy, drop: pendingDrop },
    viewing,
    setViewing,
    fileDeleteAsk,
    pendingDeleteId,
    cancelRemove: () => setPendingDeleteId(null),
    reveal,
    editorEpoch,
    openPage: host.openPage,
    refreshCurrent: host.refreshCurrent,
    refreshing,
    createPage: host.createPage,
    createChildLink: host.createChildLink,
    writeTodoPage: host.writeTodoPage,
    readImport: host.readImport,
    closeImport: host.closeImport,
    applyImport: host.applyImport,
    uploadFile: host.uploadFile,
    confirmDeleteFile: host.confirmDeleteFile,
    answerDeleteFile: host.answerDeleteFile,
    promoteViewing: host.promoteViewing,
    dropFiles: host.dropFiles,
    onEdit: host.onEdit,
    switchLocale: host.switchLocale,
    movePage: host.movePage,
    removePage: host.removePage,
    confirmRemove: host.confirmRemove,
    exportPage: host.exportPage,
    revealPage: host.revealPage,
    locate: host.locate,
    flushDrafts: host.flushDrafts,
    flushEditing: host.flushEditing,
  };
}

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  listLocal,
  loadLocal,
  withLivePageLinks,
  type EditorPage,
  type PageNode,
} from "@/store/localStore";
import { listRemote, loadRemote, type RemoteSession } from "@/store/remoteStore";
import { joinCodeFromPath, teamIdFromPath, writeAppLocation } from "@/lib/route";

/** 地址里已有 pageId 时，列表和正文一起拉；指定页失败再退回第一篇。 */
export async function loadRemoteCatalog(
  session: RemoteSession,
  preferredId: string | undefined,
  forceFirst = false,
): Promise<{ page: EditorPage | null; nodes: PageNode[] }> {
  const listPromise = listRemote(session);
  const loadPromise = preferredId && !forceFirst ? loadRemote(session, preferredId).then(
    (page) => ({ ok: true as const, page }),
    (err: unknown) => ({ ok: false as const, err }),
  ) : null;
  const list = await listPromise;
  let id = forceFirst ? list[0]?.id : (preferredId ?? list[0]?.id);
  if (!id) {
    return { page: null, nodes: list };
  }
  let loaded: EditorPage;
  if (loadPromise && id === preferredId) {
    const first = await loadPromise;
    if (first.ok) {
      loaded = first.page;
    } else if (!list[0] || id === list[0].id) {
      throw first.err;
    } else {
      id = list[0].id;
      loaded = await loadRemote(session, id);
    }
  } else {
    try {
      loaded = await loadRemote(session, id);
    } catch (err) {
      if (!list[0] || id === list[0].id) throw err;
      id = list[0].id;
      loaded = await loadRemote(session, id);
    }
  }
  return { page: withLivePageLinks(loaded, list), nodes: list };
}

type HistoryMode = "push" | "replace";

/** 打开邀请链接或空团队时，不要用当前文档把地址盖掉。 */
function rememberLocation(id: string | null, history: HistoryMode) {
  if (!joinCodeFromPath() && !teamIdFromPath()) writeAppLocation(id, history);
}

/** 本地和云端的页面列表。邀请链接还在地址栏时，不改写当前路径。 */
export function usePageCatalog({
  pageRef,
  sessionRef,
  setNodes,
  setPage,
}: {
  pageRef: MutableRefObject<EditorPage | null>;
  sessionRef: MutableRefObject<RemoteSession | null>;
  setNodes: Dispatch<SetStateAction<PageNode[]>>;
  setPage: Dispatch<SetStateAction<EditorPage | null>>;
}) {
  const refreshLocal = useCallback((selectId?: string | null, history: HistoryMode = "replace") => {
    const list = listLocal();
    setNodes(list);
    let id = selectId === undefined ? (pageRef.current?.id ?? list[0]?.id) : (selectId ?? list[0]?.id);
    let loaded = id ? loadLocal(id) : undefined;
    if (!loaded && list[0] && id !== list[0].id) {
      id = list[0].id;
      loaded = loadLocal(id);
    }
    if (!loaded) {
      setPage(null);
      rememberLocation(null, history);
      return;
    }
    const healed = withLivePageLinks(loaded, list);
    setPage(healed);
    rememberLocation(healed.id, history);
  }, [pageRef, setNodes, setPage]);

  const refreshRemote = useCallback(async (nextSession: RemoteSession, selectId?: string | null, history: HistoryMode = "replace") => {
    const stale = () => sessionRef.current !== nextSession;
    const preferredId = selectId === undefined ? pageRef.current?.id : (selectId ?? undefined);
    const opened = await loadRemoteCatalog(nextSession, preferredId, selectId === null);
    if (stale()) return null;
    setNodes(opened.nodes);
    if (!opened.page) {
      setPage(null);
      rememberLocation(null, history);
      return opened;
    }
    setPage(opened.page);
    rememberLocation(opened.page.id, history);
    return opened;
  }, [pageRef, sessionRef, setNodes, setPage]);

  return { refreshLocal, refreshRemote };
}

import type { PageLinkData } from "@/components/editor/block-editor/tools/PageLinkTool";
import { trySaveEditor } from "@/lib/document/insertBlocks";
import { writeAppLocation } from "@/lib/route";
import { rememberPageVisit } from "@/store/recentPages";
import {
  createLocal,
  listLocal,
  loadLocal,
  removeLocal,
  reparentLocal,
  saveLocal,
  titleFromBody,
  withLivePageLinks,
  type EditorPage,
} from "@/store/localStore";
import { createRemote, listRemote, loadRemote, removeRemote, reparentRemote, saveRemote } from "@/store/remoteStore";
import { canWriteTeam, writeActiveTeamId } from "@/store/teamStore";
import { draftUser, readDraft } from "@/store/draftStore";
import { mergeDocuments } from "@/lib/document/merge";
import { documentVersion } from "@/lib/document/version";
import { isMissingPageError, isRetryableSaveError, planDraftSync } from "@/lib/document/syncDraft";
import type { PageActionHost } from "./types";
import { isCurrentOpen } from "@/lib/document/editorChange";

export function bindPageOpen(host: PageActionHost) {
  host.openPage = async (id, history = "push", options) => {
    const ticket = ++host.openSeqRef.current;
    rememberPageVisit(id);
    host.setSidebarOpen(false);
    if (history !== "none") {
      writeAppLocation(id, host.pageRef.current?.id === id ? "replace" : history);
    }
    host.setError("");
    host.setReveal(null);
    if (host.pageRef.current?.id !== id) {
      host.remoteChangeRef.current = null;
      host.setRemoteChange(null);
      host.ignoredVersionRef.current = null;
      await host.flushEditing();
    } else {
      // 从空团队回到同一篇时编辑器会重新挂载，先换上最新的正文
      host.setPage(host.pageRef.current);
    }
    if (!isCurrentOpen(ticket, host.openSeqRef.current)) {
      return;
    }
    if (!host.session) {
      const loaded = loadLocal(id);
      if (!loaded) {
        host.refreshLocal(null, "replace");
        return;
      }
      host.setPage(withLivePageLinks(loaded, listLocal()));
      host.revealDocument();
      return;
    }
    const user = draftUser(host.session);
    const draft = await readDraft(user, id).catch(() => null);
    if (!isCurrentOpen(ticket, host.openSeqRef.current)) {
      return;
    }
    const cachedList = !options?.freshList && host.nodes.some((node) => node.id === id);
    let list: Awaited<ReturnType<typeof listRemote>>;
    let loaded: EditorPage;
    try {
      if (cachedList) {
        list = host.nodes;
      } else {
        list = await listRemote(host.session);
        if (host.stale(host.session) || !isCurrentOpen(ticket, host.openSeqRef.current)) {
          return;
        }
        if (!list.some((node) => node.id === id)) {
          await host.refreshRemote(host.session, null, "replace");
          return;
        }
      }
      try {
        loaded = await loadRemote(host.session, id);
      } catch (err) {
        if (!cachedList || !isMissingPageError(err)) {
          throw err;
        }
        list = await listRemote(host.session);
        if (host.stale(host.session) || !isCurrentOpen(ticket, host.openSeqRef.current)) {
          return;
        }
        if (!list.some((node) => node.id === id)) {
          await host.refreshRemote(host.session, null, "replace");
          return;
        }
        loaded = await loadRemote(host.session, id);
      }
    } catch (err) {
      if (!isCurrentOpen(ticket, host.openSeqRef.current)) {
        return;
      }
      if (draft && isRetryableSaveError(err)) {
        host.showStoredDraft(draft);
        if (draft.dirty) {
          host.setHint(host.t("app.savedLocally"));
        }
        return;
      }
      host.setError(err instanceof Error ? err.message : host.t("app.failedToLoadRemotePages"));
      return;
    }
    if (host.stale(host.session) || !isCurrentOpen(ticket, host.openSeqRef.current)) {
      return;
    }
    if (draft && (draft.dirty || draft.baseUpdatedAt > loaded.updatedAt)) {
      const healed = withLivePageLinks({ ...loaded, body: draft.body, title: titleFromBody(draft.body) }, list);
      host.pageRef.current = healed;
      host.draftDirtyRef.current = draft.dirty;
      host.baseRef.current = {
        id,
        updatedAt: draft.baseUpdatedAt,
        version: documentVersion(draft.baseUpdatedAt),
        body: draft.baseBody,
      };
      if (list !== host.nodes) {
        host.setNodes(list);
      }
      host.setPage(healed);
      host.revealDocument();
      if (draft.dirty) {
        void host.flushDrafts(new Map([[loaded.id, loaded]]));
      }
      return;
    }
    const healed = withLivePageLinks(loaded, list);
    if (list !== host.nodes) {
      host.setNodes(list);
    }
    host.setPage(healed);
    host.revealDocument();
    await host.rememberClean(host.session, loaded).catch(() => undefined);
  };
  host.openPageRef.current = host.openPage;

  host.refreshCurrent = async () => {
    if (host.refreshingRef.current) {
      return;
    }
    host.refreshingRef.current = true;
    host.setRefreshing(true);
    host.setError("");
    try {
      const id = host.pageRef.current?.id ?? null;
      const active = host.sessionRef.current;
      if (!active) {
        host.refreshLocal(id);
        host.setEditorEpoch((value) => value + 1);
        return;
      }
      if (id) {
        const flushed = await host.flushEditing();
        if (host.sessionRef.current !== active || flushed === "blocked") {
          return;
        }
        if (flushed === "synced" && host.pageRef.current?.id === id && !host.draftDirtyRef.current) {
          const list = await listRemote(active);
          if (host.sessionRef.current !== active) {
            return;
          }
          host.setNodes(list);
          const current = host.pageRef.current;
          if (current?.id === id) {
            const healed = withLivePageLinks(current, list);
            if (healed !== current) {
              host.pageRef.current = healed;
              host.setPage(healed);
            }
          }
          host.setEditorEpoch((value) => value + 1);
          return;
        }
        await host.openPage(id, "none", { freshList: true });
        host.setEditorEpoch((value) => value + 1);
        return;
      }
      await host.refreshRemote(active, null, "replace");
    } catch (err) {
      host.setError(err instanceof Error ? err.message : host.t("app.failedToLoadRemotePages"));
    } finally {
      host.refreshingRef.current = false;
      host.setRefreshing(false);
    }
  };

  host.createChildLink = async () => {
    const parentId = host.pageRef.current?.id ?? null;
    if (!host.session) {
      const created = createLocal(parentId);
      host.setNodes(listLocal());
      return { pageId: created.id, slug: created.id, title: created.title };
    }
    const created = await createRemote(host.session, parentId, host.pageRef.current?.teamId);
    host.setNodes(await listRemote(host.session));
    return { pageId: created.id, slug: created.id, title: created.title };
  };

  host.appendChildLink = async (parentId: string, link: PageLinkData) => {
    const current = host.pageRef.current?.id === parentId ? host.pageRef.current : null;
    let body: import("@myblog/shared").EditorJsDocument | undefined;
    if (current && host.editorRef.current) {
      window.clearTimeout(host.saveTimer.current);
      body = (await trySaveEditor(host.editorRef.current)) ?? undefined;
    }
    const block = { type: "pageLink", data: link };
    if (!host.session) {
      const parent = current ?? loadLocal(parentId);
      if (parent) {
        saveLocal({ ...parent, body: { ...(body ?? parent.body), blocks: [...(body ?? parent.body).blocks, block] } });
      }
      return;
    }
    const latest = await loadRemote(host.session, parentId);
    let nextBody = body ?? latest.body;
    const base = host.baseRef.current;
    if (current && base?.id === parentId) {
      const decision = planDraftSync({
        baseBody: base.body,
        localBody: nextBody,
        latestBody: latest.body,
        personal: !latest.teamId,
      });
      if (decision.kind === "upload") {
        nextBody = decision.body;
      } else if (decision.kind === "unchanged") {
        nextBody = latest.body;
      } else {
        nextBody = mergeDocuments(base.body, nextBody, latest.body).build({}, latest.teamId ? "theirs" : "ours");
      }
    } else if (!current) {
      nextBody = latest.body;
    }
    const linked = nextBody.blocks.some((item) => item.type === "pageLink" && String(item.data.pageId ?? "") === link.pageId);
    const saved = await saveRemote(
      host.session,
      {
        ...latest,
        body: linked ? nextBody : { ...nextBody, blocks: [...nextBody.blocks, block] },
      },
      {},
      latest.updatedAt,
      documentVersion(latest),
    );
    const savedVersion = documentVersion(saved);
    host.noteSelfSavedVersion(saved.id, savedVersion);
    await host.rememberClean(host.session, saved).catch(() => undefined);
    if (host.pageRef.current?.id === parentId) {
      host.baseRef.current = { id: saved.id, updatedAt: saved.updatedAt, version: savedVersion, body: saved.body };
    }
  };

  host.createPage = async (parentId, teamId) => {
    host.setError("");
    try {
      await host.flushEditing();
      const inherited = parentId ? (host.nodes.find((node) => node.id === parentId)?.teamId ?? null) : null;
      const preferredTeam = teamId !== undefined ? teamId : host.activeTeamId;
      const writingTeam =
        !parentId && preferredTeam && canWriteTeam(host.teams.find((team) => team.id === preferredTeam)?.role) ? preferredTeam : null;
      if (teamId !== undefined) {
        writeActiveTeamId(teamId);
        host.setActiveTeamId(teamId);
      }
      const created = host.session ? await createRemote(host.session, parentId, inherited || writingTeam) : createLocal(parentId);
      if (parentId) {
        await host.appendChildLink(parentId, { pageId: created.id, slug: created.id, title: created.title });
      }
      if (host.session) {
        const list = await listRemote(host.session);
        if (host.stale(host.session)) {
          return;
        }
        host.setNodes(list);
        const healed = withLivePageLinks(created, list);
        host.draftDirtyRef.current = false;
        host.pageRef.current = healed;
        host.setPage(healed);
        writeAppLocation(healed.id, "push");
        await host.rememberClean(host.session, created).catch(() => undefined);
      } else {
        host.refreshLocal(created.id, "push");
      }
      host.revealDocument();
    } catch (err) {
      host.setError(err instanceof Error ? err.message : host.t("app.failedToCreatePage"));
    }
  };

  host.movePage = async (id, parentId) => {
    const currentId = host.pageRef.current?.id ?? null;
    const source = host.nodes.find((node) => node.id === id);
    const touched = new Set([id, parentId, source?.parentId ?? null]);
    host.setError("");
    try {
      if (!host.session) {
        reparentLocal(id, parentId);
        if (currentId && currentId !== id && touched.has(currentId)) {
          host.setEditorEpoch((value) => value + 1);
        }
        host.refreshLocal(currentId);
        return;
      }
      await reparentRemote(host.session, id, parentId);
      if (currentId && currentId !== id && touched.has(currentId)) {
        host.setEditorEpoch((value) => value + 1);
      }
      await host.refreshRemote(host.session, currentId);
    } catch (err) {
      host.setError(err instanceof Error ? err.message : host.t("app.failedToMovePage"));
    }
  };

  host.removePage = (id) => {
    host.setPendingDeleteId(id);
  };

  host.confirmRemove = async () => {
    const id = host.pendingDeleteId;
    if (!id) {
      return;
    }
    host.setPendingDeleteId(null);
    host.setError("");
    const dropped = descendantIds(host.nodes, id);
    const currentId = host.pageRef.current?.id ?? null;
    /** 删的不是正在看的这篇，就留在原处 */
    const keep = currentId !== null && !dropped.includes(currentId);
    const inParent = keep && host.nodes.find((node) => node.id === id)?.parentId === currentId;
    try {
      if (!host.session) {
        if (keep) await host.flushEditing();
        removeLocal(id);
        if (keep) {
          host.refreshLocal(currentId);
          if (inParent) host.setEditorEpoch((value) => value + 1);
          return;
        }
        host.setPage(null);
        host.refreshLocal(null);
        return;
      }
      for (const targetId of dropped) {
        await removeRemote(host.session, targetId);
      }
      if (keep) {
        if (inParent) {
          await host.refreshCurrent();
        } else {
          await host.refreshSidebar(host.session);
        }
        return;
      }
      host.setPage(null);
      await host.refreshRemote(host.session, null);
    } catch (err) {
      host.setError(err instanceof Error ? err.message : host.t("app.failedToDelete"));
    }
  };
}

function descendantIds(nodes: PageActionHost["nodes"], rootId: string): string[] {
  const drop = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const node of nodes) {
      if (node.parentId && drop.has(node.parentId) && !drop.has(node.id)) {
        drop.add(node.id);
        grew = true;
      }
    }
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const depthOf = (id: string) => {
    let depth = 0;
    let current = byId.get(id);
    const seen = new Set<string>();
    while (current?.parentId && !seen.has(current.id)) {
      seen.add(current.id);
      depth += 1;
      current = byId.get(current.parentId);
    }
    return depth;
  };
  return [...drop].sort((a, b) => depthOf(b) - depthOf(a));
}

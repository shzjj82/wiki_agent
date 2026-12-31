import { trySaveEditor } from "@/lib/document/insertBlocks";
import { unchangedDocument } from "@/lib/document/equivalent";
import { mergeDocuments, sameDocument } from "@/lib/document/merge";
import { isMissingPageError, isRetryableSaveError, orderDrafts, planDraftSync } from "@/lib/document/syncDraft";
import { documentVersion, isNewerVersion } from "@/lib/document/version";
import { draftUser, listDirtyDrafts, readDraft, readDraftLocal, writeDraft, writeDraftNow, type PageDraft } from "@/store/draftStore";
import { retitlePageLink, titleFromBody, saveLocal, type EditorPage } from "@/store/localStore";
import { promoteDocument } from "@/store/fileStore";
import { listRemote, loadRemote, saveRemote, VERSION_CONFLICT, type RemoteSession } from "@/store/remoteStore";
import { teamIdFromPath, writeAppLocation } from "@/lib/route";
import type { PageActionHost } from "./types";

function schedulePersist(host: PageActionHost, next: EditorPage) {
  window.clearTimeout(host.saveTimer.current);
  if (host.conflictRef.current || host.remoteChangeRef.current) {
    return;
  }
  host.setHint((prev) => (prev === host.t("app.saving") ? prev : host.t("app.saving")));
  host.saveTimer.current = window.setTimeout(() => void host.persist(next), 700);
}

function showSavedPage(host: PageActionHost, saved: EditorPage) {
  const current = host.page;
  if (!current || current.id !== saved.id || current.title !== saved.title || current.updatedAt !== saved.updatedAt || current.parentId !== saved.parentId) {
    host.setPage(saved);
  }
}

async function keepNewerTyping(host: PageActionHost, next: EditorPage, saved: EditorPage): Promise<boolean> {
  if (host.pageRef.current?.id !== next.id) {
    host.patchSidebarNode(saved);
    return false;
  }
  const live = (await trySaveEditor(host.editorRef.current)) ?? host.pageRef.current?.body ?? null;
  if (!live || sameDocument(live, next.body) || sameDocument(live, saved.body)) {
    return false;
  }
  const previousTitle = host.pageRef.current?.title;
  const typed = { ...saved, body: live, title: titleFromBody(live) };
  host.pageRef.current = typed;
  host.draftDirtyRef.current = true;
  try {
    if (host.sessionRef.current) {
      host.stashPage(typed, true);
    } else {
      saveLocal(typed);
    }
  } catch (err) {
    host.setError(err instanceof Error ? err.message : host.t("app.failedToSave"));
  }
  if (typed.title !== previousTitle || host.page?.title !== typed.title) {
    host.setPage(typed);
  }
  host.patchSidebarNode({ ...saved, title: typed.title });
  schedulePersist(host, typed);
  return true;
}

export function bindPageSave(host: PageActionHost) {
  host.stale = (nextSession) => host.sessionRef.current !== nextSession;

  host.revealDocument = () => {
    if (teamIdFromPath()) {
      writeAppLocation(host.pageRef.current?.id ?? null);
    }
  };

  host.patchSidebarNode = (next) => {
    host.setNodes((prev) => {
      let changed = false;
      const mapped = prev.map((node) => {
        if (node.id !== next.id) {
          return node;
        }
        if (
          node.title === next.title &&
          node.updatedAt === next.updatedAt &&
          node.version === next.version &&
          node.parentId === next.parentId &&
          (node.teamId ?? null) === (next.teamId ?? null)
        ) {
          return node;
        }
        changed = true;
        return {
          id: next.id,
          title: next.title,
          parentId: next.parentId,
          updatedAt: next.updatedAt,
          version: next.version ?? documentVersion(next),
          teamId: next.teamId,
        };
      });
      return changed ? mapped : prev;
    });
  };

  host.refreshSidebar = async (active) => {
    try {
      const list = await listRemote(active);
      if (!host.stale(active)) {
        host.setNodes(list);
      }
    } catch {
      // 列表刷新失败时，正文同步仍然继续
    }
  };

  host.mirrorParentLink = async (active, child) => {
    if (!child.parentId || host.pageRef.current?.id === child.parentId) {
      return;
    }
    const parent = await loadRemote(active, child.parentId);
    const body = retitlePageLink(parent.body, child.id, child.title);
    if (!body) {
      return;
    }
    const saved = await saveRemote(active, { ...parent, body }, {}, parent.updatedAt, documentVersion(parent));
    host.noteSelfSavedVersion(saved.id, documentVersion(saved));
  };

  host.showRemote = (next, dirty) => {
    host.draftDirtyRef.current = dirty;
    host.pageRef.current = next;
    host.setPage(next);
    host.setEditorEpoch((value) => value + 1);
    host.patchSidebarNode(next);
  };

  host.stashPage = (next, dirty) => {
    const active = host.sessionRef.current;
    if (!active) {
      return;
    }
    const user = draftUser(active);
    const base = host.baseRef.current?.id === next.id ? host.baseRef.current : null;
    const previous = readDraftLocal(user, next.id);
    writeDraftNow({
      user,
      pageId: next.id,
      title: next.title,
      parentId: next.parentId,
      teamId: next.teamId ?? null,
      body: next.body,
      baseUpdatedAt: base?.updatedAt ?? previous?.baseUpdatedAt ?? next.updatedAt,
      baseBody: base?.body ?? previous?.baseBody ?? next.body,
      dirty,
      savedAt: new Date().toISOString(),
    });
  };

  host.rememberDirty = async (active, next) => {
    const user = draftUser(active);
    const existing = await readDraft(user, next.id).catch(() => null);
    const base = host.baseRef.current?.id === next.id ? host.baseRef.current : null;
    await writeDraft({
      user,
      pageId: next.id,
      title: next.title,
      parentId: next.parentId,
      teamId: next.teamId ?? null,
      body: next.body,
      baseUpdatedAt: base?.updatedAt ?? existing?.baseUpdatedAt ?? next.updatedAt,
      baseBody: base?.body ?? existing?.baseBody ?? next.body,
      dirty: true,
      savedAt: new Date().toISOString(),
    }).catch(() => undefined);
  };

  host.rememberClean = async (active, saved) => {
    await writeDraft({
      user: draftUser(active),
      pageId: saved.id,
      title: saved.title,
      parentId: saved.parentId,
      teamId: saved.teamId ?? null,
      body: saved.body,
      baseUpdatedAt: saved.updatedAt,
      baseBody: saved.body,
      dirty: false,
      savedAt: saved.updatedAt,
    }).catch(() => undefined);
  };

  host.noteRetryable = (err, pageId) => {
    if (isMissingPageError(err)) {
      host.giveUpRef.current.add(pageId);
      return false;
    }
    if (!isRetryableSaveError(err)) {
      return false;
    }
    host.setHint(host.t("app.savedLocally"));
    host.setError("");
    return true;
  };

  host.sameAsOpened = (body) => {
    const current = host.pageRef.current;
    const base = host.baseRef.current;
    const server = current && base?.id === current.id ? base.body : null;
    if (!unchangedDocument(host.focusedBodyRef.current, body, server)) {
      return false;
    }
    host.focusedBodyRef.current = body;
    return true;
  };

  host.persist = (next) => {
    const run = host.saveChain.current.then(() => host.persistNow(next));
    host.saveChain.current = run.catch(() => undefined);
    return run;
  };

  host.persistNow = async (next) => {
    if (host.conflictRef.current || host.remoteChangeRef.current) {
      return false;
    }
    const viewingId = host.pageRef.current?.id;
    try {
      if (!host.session) {
        const saved = saveLocal(next);
        if (host.pageRef.current?.id === viewingId && viewingId === next.id) {
          if (await keepNewerTyping(host, next, saved)) {
            return true;
          }
          host.draftDirtyRef.current = false;
          host.pageRef.current = saved;
          showSavedPage(host, saved);
        }
        host.patchSidebarNode(saved);
      } else {
        await host.rememberDirty(host.session, next);
        host.giveUpRef.current.delete(next.id);
        let { body } = await promoteDocument(host.session, next.body);
        let merged = false;
        let serverVersion: string | undefined;
        let serverVersionNum: number | undefined;
        const base = host.baseRef.current;
        if (host.sameAsOpened(body)) {
          if (base?.id === next.id) {
            let latest: EditorPage;
            try {
              latest = await loadRemote(host.session, next.id);
            } catch (err) {
              if (host.noteRetryable(err, next.id)) {
                return false;
              }
              throw err;
            }
            if (host.stale(host.session)) {
              return true;
            }
            const latestVersion = documentVersion(latest);
            if (!sameDocument(latest.body, body)) {
              if (host.pageRef.current?.id === next.id && isNewerVersion(latestVersion, base.version)) {
                host.draftDirtyRef.current = false;
                host.notifyRemoteChange({
                  pageId: latest.id,
                  action: "updated",
                  title: latest.title || next.title,
                  currentVersion: base.version,
                  remoteVersion: latestVersion,
                  remoteUpdatedAt: latest.updatedAt,
                  hasLocalChanges: false,
                  latest,
                });
                host.patchSidebarNode(latest);
                return false;
              }
              await host.rememberClean(host.session, latest);
              host.baseRef.current = { id: latest.id, updatedAt: latest.updatedAt, version: latestVersion, body: latest.body };
              if (host.pageRef.current?.id === next.id) {
                if (await keepNewerTyping(host, next, latest)) {
                  return true;
                }
                host.draftDirtyRef.current = false;
                host.showRemote(latest, false);
              } else {
                host.patchSidebarNode(latest);
              }
              await host.refreshSidebar(host.session);
              host.setHint(host.t(next.teamId ? "collab.pulled" : "collab.mergedOwn"));
              host.setError("");
              return true;
            }
            if (latest.updatedAt !== base.updatedAt || latestVersion !== base.version) {
              host.baseRef.current = { id: latest.id, updatedAt: latest.updatedAt, version: latestVersion, body: latest.body };
            }
          }
          const updatedAt = host.baseRef.current?.id === next.id ? host.baseRef.current.updatedAt : next.updatedAt;
          await host.rememberClean(host.session, { ...next, body, title: titleFromBody(body), updatedAt });
          if (host.stale(host.session)) {
            return true;
          }
          if (host.pageRef.current?.id === next.id) {
            if (await keepNewerTyping(host, next, { ...next, body, title: titleFromBody(body), updatedAt })) {
              return true;
            }
            host.draftDirtyRef.current = false;
          }
          host.setHint(host.t("app.saved"));
          host.setError("");
          return true;
        }
        if (base?.id === next.id) {
          let latest: EditorPage;
          try {
            latest = await loadRemote(host.session, next.id);
          } catch (err) {
            if (host.noteRetryable(err, next.id)) {
              return false;
            }
            throw err;
          }
          if (host.stale(host.session)) {
            return true;
          }
          serverVersion = latest.updatedAt;
          serverVersionNum = documentVersion(latest);
          if (
            host.pageRef.current?.id === next.id &&
            isNewerVersion(serverVersionNum, base.version) &&
            !sameDocument(latest.body, base.body) &&
            !sameDocument(body, latest.body)
          ) {
            const preview = mergeDocuments(base.body, body, latest.body);
            if (preview.conflicts.length > 0) {
              window.clearTimeout(host.saveTimer.current);
              host.notifyRemoteChange({
                pageId: next.id,
                action: "updated",
                title: latest.title || next.title,
                currentVersion: base.version,
                remoteVersion: serverVersionNum,
                remoteUpdatedAt: latest.updatedAt,
                hasLocalChanges: true,
                latest,
              });
              return false;
            }
          }
          const decision = planDraftSync({
            baseBody: base.body,
            localBody: body,
            latestBody: latest.body,
            personal: !next.teamId,
          });
          if (decision.kind === "unchanged") {
            await host.rememberClean(host.session, latest);
            if (host.stale(host.session)) {
              return true;
            }
            host.baseRef.current = { id: latest.id, updatedAt: latest.updatedAt, version: serverVersionNum, body: latest.body };
            if (host.pageRef.current?.id === next.id) {
              const typed = (await trySaveEditor(host.editorRef.current)) ?? next.body;
              const shown = mergeDocuments(next.body, typed, latest.body).build();
              const dirty = !sameDocument(shown, latest.body);
              if (dirty) {
                host.showRemote({ ...latest, body: shown, title: titleFromBody(shown) }, true);
                host.onEdit(shown);
              } else if (await keepNewerTyping(host, next, latest)) {
                return true;
              } else {
                host.draftDirtyRef.current = false;
                host.pageRef.current = latest;
                showSavedPage(host, latest);
                host.patchSidebarNode(latest);
              }
            } else {
              host.patchSidebarNode(latest);
            }
            await host.refreshSidebar(host.session);
            host.setHint(host.t("app.saved"));
            host.setError("");
            return true;
          }
          if (decision.kind === "conflict") {
            window.clearTimeout(host.saveTimer.current);
            const found = { mine: { ...next, body }, latest, result: decision.result };
            host.conflictRef.current = found;
            host.setConflict(found);
            host.setHint("");
            return false;
          }
          body = decision.body;
          merged = !sameDocument(body, next.body);
        }
        const previousTitle = base?.id === next.id ? titleFromBody(base.body) : null;
        const saved = await saveRemote(
          host.session,
          { ...next, body, title: titleFromBody(body) },
          {},
          serverVersion,
          serverVersionNum,
        );
        const savedVersion = documentVersion(saved);
        host.noteSelfSavedVersion(saved.id, savedVersion);
        await host.rememberClean(host.session, saved);
        const titleChanged = previousTitle === null || previousTitle !== saved.title;
        if (saved.parentId && host.pageRef.current?.id !== saved.parentId && titleChanged) {
          await host.mirrorParentLink(host.session, saved).catch(() => undefined);
        }
        if (host.stale(host.session)) {
          return true;
        }
        host.baseRef.current = { id: saved.id, updatedAt: saved.updatedAt, version: savedVersion, body: saved.body };
        if (host.pageRef.current?.id === next.id && merged) {
          const typed = (await trySaveEditor(host.editorRef.current)) ?? next.body;
          const shown = mergeDocuments(next.body, typed, saved.body).build();
          const dirty = !sameDocument(shown, saved.body);
          host.showRemote({ ...saved, body: shown, title: titleFromBody(shown) }, dirty);
          if (dirty) {
            host.onEdit(shown);
          }
          await host.refreshSidebar(host.session);
          host.setHint(host.t(next.teamId ? "collab.merged" : "collab.mergedOwn"));
          host.setError("");
          return true;
        }
        if (host.pageRef.current?.id === next.id) {
          if (await keepNewerTyping(host, next, saved)) {
            return true;
          }
          host.draftDirtyRef.current = false;
          host.pageRef.current = saved;
          showSavedPage(host, saved);
        }
        host.patchSidebarNode(saved);
        if (merged) {
          await host.refreshSidebar(host.session);
        }
      }
      host.setHint(host.t("app.saved"));
      host.setError("");
      return true;
    } catch (err) {
      if (host.session && err instanceof Error && err.message === VERSION_CONFLICT) {
        // 服务端版本已更新：立即检查远端版本并弹窗提醒，防止直接覆盖新改动
        if (host.pageRef.current?.id === next.id) {
          void host.checkRemoteVersion(next.id);
        } else {
          schedulePersist(host, next);
        }
        return false;
      }
      if (host.session && host.noteRetryable(err, next.id)) {
        return false;
      }
      host.setHint("");
      host.setError(err instanceof Error ? err.message : host.t("app.failedToSave"));
      return false;
    }
  };

  host.flushEditing = async () => {
    const current = host.pageRef.current;
    const editor = host.editorRef.current;
    if (!current || !editor) {
      return "clean";
    }
    if (host.conflictRef.current || host.remoteChangeRef.current) {
      return "blocked";
    }
    window.clearTimeout(host.saveTimer.current);
    const body = await trySaveEditor(editor);
    if (!body) {
      return "clean";
    }
    window.clearTimeout(host.saveTimer.current);
    if (host.sameAsOpened(body)) {
      host.draftDirtyRef.current = false;
      return "clean";
    }
    const baseBefore = host.baseRef.current;
    const ok = await host.persist({ ...current, body, title: titleFromBody(body) });
    window.clearTimeout(host.saveTimer.current);
    if (!ok || host.conflictRef.current || host.remoteChangeRef.current) {
      return "blocked";
    }
    return host.baseRef.current === baseBefore ? "clean" : "synced";
  };

  host.showStoredDraft = (draft) => {
    const page: EditorPage = {
      id: draft.pageId,
      title: titleFromBody(draft.body),
      parentId: draft.parentId,
      teamId: draft.teamId,
      body: draft.body,
      updatedAt: draft.savedAt,
      version: documentVersion(draft.baseUpdatedAt),
    };
    host.pageRef.current = page;
    host.draftDirtyRef.current = draft.dirty;
    host.baseRef.current = {
      id: draft.pageId,
      updatedAt: draft.baseUpdatedAt,
      version: documentVersion(draft.baseUpdatedAt),
      body: draft.baseBody,
    };
    host.setPage(page);
    host.revealDocument();
  };

  host.flushDrafts = (prefetched) => {
    const active = host.sessionRef.current;
    if (!active) {
      return Promise.resolve();
    }
    const run = host.saveChain.current.then(() => host.flushDraftsNow(active, prefetched));
    host.saveChain.current = run.catch(() => undefined);
    return run;
  };

  host.flushDraftsNow = async (active: RemoteSession, prefetched?: ReadonlyMap<string, EditorPage>) => {
    if (host.conflictRef.current || host.remoteChangeRef.current || host.stale(active)) {
      return;
    }
    const drafts = orderDrafts(await listDirtyDrafts(draftUser(active)).catch(() => [] as PageDraft[]));
    let syncedOpen = false;
    for (const draft of drafts) {
      if (host.stale(active) || host.conflictRef.current || host.remoteChangeRef.current) {
        return;
      }
      if (host.giveUpRef.current.has(draft.pageId)) {
        continue;
      }
      let latest: EditorPage;
      try {
        latest = prefetched?.get(draft.pageId) ?? (await loadRemote(active, draft.pageId));
      } catch (err) {
        if (host.noteRetryable(err, draft.pageId) || isMissingPageError(err)) {
          if (isMissingPageError(err) && host.pageRef.current?.id === draft.pageId) {
            host.setError(err instanceof Error ? err.message : host.t("app.pageNotFound"));
          }
          if (isRetryableSaveError(err)) {
            return;
          }
          continue;
        }
        continue;
      }
      if (host.stale(active)) {
        return;
      }
      const latestVersion = documentVersion(latest);
      const draftBaseVersion = documentVersion(draft.baseUpdatedAt);
      if (
        host.pageRef.current?.id === draft.pageId &&
        isNewerVersion(latestVersion, draftBaseVersion) &&
        !sameDocument(latest.body, draft.baseBody) &&
        !sameDocument(draft.body, latest.body)
      ) {
        const preview = mergeDocuments(draft.baseBody, draft.body, latest.body);
        if (preview.conflicts.length > 0) {
          host.notifyRemoteChange({
            pageId: draft.pageId,
            action: "updated",
            title: latest.title || draft.title,
            currentVersion: draftBaseVersion,
            remoteVersion: latestVersion,
            remoteUpdatedAt: latest.updatedAt,
            hasLocalChanges: true,
            latest,
          });
          continue;
        }
      }
      const decision = planDraftSync({
        baseBody: draft.baseBody,
        localBody: draft.body,
        latestBody: latest.body,
        personal: !draft.teamId,
      });
      if (decision.kind === "unchanged") {
        await host.rememberClean(active, latest);
        if (host.pageRef.current?.id === draft.pageId) {
          host.draftDirtyRef.current = false;
          host.baseRef.current = { id: latest.id, updatedAt: latest.updatedAt, version: latestVersion, body: latest.body };
          syncedOpen = true;
        }
        host.patchSidebarNode(latest);
        continue;
      }
      if (decision.kind === "upload" && unchangedDocument(null, decision.body, latest.body)) {
        await host.rememberClean(active, latest);
        if (host.pageRef.current?.id === draft.pageId) {
          host.draftDirtyRef.current = false;
          host.baseRef.current = { id: latest.id, updatedAt: latest.updatedAt, version: latestVersion, body: latest.body };
          syncedOpen = true;
        }
        host.patchSidebarNode(latest);
        continue;
      }
      if (decision.kind === "conflict") {
        if (host.pageRef.current?.id === draft.pageId) {
          const found = {
            mine: { ...latest, body: draft.body, title: titleFromBody(draft.body), parentId: draft.parentId, teamId: draft.teamId },
            latest,
            result: decision.result,
          };
          host.conflictRef.current = found;
          host.setConflict(found);
          host.setHint("");
        }
        continue;
      }
      try {
        const promoted = await promoteDocument(active, decision.body);
        const saved = await saveRemote(
          active,
          {
            ...latest,
            body: promoted.body,
            title: titleFromBody(promoted.body),
            parentId: draft.parentId,
            teamId: draft.teamId,
          },
          {},
          latest.updatedAt,
          latestVersion,
        );
        const savedVersion = documentVersion(saved);
        host.noteSelfSavedVersion(saved.id, savedVersion);
        await host.rememberClean(active, saved);
        if (host.stale(active)) {
          return;
        }
        if (host.pageRef.current?.id !== draft.pageId) {
          host.patchSidebarNode(saved);
          continue;
        }
        const editor = host.editorPageRef.current === draft.pageId ? host.editorRef.current : null;
        if (!editor) {
          host.showRemote(saved, false);
          syncedOpen = true;
          continue;
        }
        const typed = (await trySaveEditor(editor)) ?? promoted.body;
        const shown = mergeDocuments(promoted.body, typed, saved.body).build();
        const dirty = !sameDocument(shown, saved.body);
        if (dirty) {
          host.showRemote({ ...saved, body: shown, title: titleFromBody(shown) }, true);
          host.onEdit(shown);
        } else {
          host.draftDirtyRef.current = false;
          host.baseRef.current = { id: saved.id, updatedAt: saved.updatedAt, version: savedVersion, body: saved.body };
          host.pageRef.current = saved;
          host.setPage(saved);
          host.patchSidebarNode(saved);
          syncedOpen = true;
        }
      } catch (err) {
        if (err instanceof Error && err.message === VERSION_CONFLICT && host.pageRef.current?.id === draft.pageId) {
          void host.checkRemoteVersion(draft.pageId);
          return;
        }
        if (host.noteRetryable(err, draft.pageId)) {
          return;
        }
        if (isMissingPageError(err) && host.pageRef.current?.id === draft.pageId) {
          host.setError(err instanceof Error ? err.message : host.t("app.pageNotFound"));
        }
      }
    }
    if (syncedOpen && !host.conflictRef.current && !host.remoteChangeRef.current) {
      host.setHint(host.t("app.saved"));
      host.setError("");
    }
    await host.refreshSidebar(active);
  };

  host.onEdit = (body, pageId) => {
    const current = host.pageRef.current;
    if (!current || host.readOnlyRef.current) {
      return;
    }
    if (pageId && pageId !== current.id) {
      return;
    }
    if (host.sameAsOpened(body)) {
      window.clearTimeout(host.saveTimer.current);
      host.draftDirtyRef.current = false;
      return;
    }
    const title = titleFromBody(body);
    const next = { ...current, body, title };
    host.giveUpRef.current.delete(current.id);
    host.draftDirtyRef.current = true;
    host.pageRef.current = next;
    try {
      if (host.sessionRef.current) {
        host.stashPage(next, true);
      } else {
        saveLocal(next);
      }
    } catch (err) {
      host.setError(err instanceof Error ? err.message : host.t("app.failedToSave"));
    }
    if (title !== current.title) {
      host.setPage(next);
      host.setNodes((prev) => prev.map((node) => (node.id === next.id ? { ...node, title: next.title } : node)));
    }
    schedulePersist(host, next);
  };
}

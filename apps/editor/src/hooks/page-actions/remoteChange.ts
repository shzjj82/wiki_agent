import { trySaveEditor } from "@/lib/document/insertBlocks";
import { mergeDocuments, sameDocument } from "@/lib/document/merge";
import { documentVersion, editorClientId, isNewerVersion } from "@/lib/document/version";
import { titleFromBody, withLivePageLinks } from "@/store/localStore";
import { listRemote, loadRemote } from "@/store/remoteStore";
import type { PageActionHost, RemoteDocumentChange } from "./types";

const MAX_TRACKED_SELF_VERSIONS = 20;

export function bindPageRemoteChange(host: PageActionHost) {
  host.noteSelfSavedVersion = (pageId, version) => {
    if (!pageId || !Number.isFinite(version) || version <= 0) {
      return;
    }
    const normalized = Math.trunc(version);
    let bucket = host.selfVersionsRef.current.get(pageId);
    if (!bucket) {
      bucket = new Set<number>();
      host.selfVersionsRef.current.set(pageId, bucket);
    }
    bucket.add(normalized);
    if (bucket.size > MAX_TRACKED_SELF_VERSIONS) {
      const oldest = bucket.values().next().value;
      if (oldest !== undefined) {
        bucket.delete(oldest);
      }
    }
  };

  host.notifyRemoteChange = (change: RemoteDocumentChange) => {
    if (host.pageRef.current?.id !== change.pageId) {
      return;
    }
    window.clearTimeout(host.saveTimer.current);
    const ignored = host.ignoredVersionRef.current;
    if (
      change.action === "updated" &&
      !change.hasLocalChanges &&
      ignored?.pageId === change.pageId &&
      ignored.version >= change.remoteVersion
    ) {
      return;
    }
    const existing = host.remoteChangeRef.current;
    if (
      existing &&
      existing.pageId === change.pageId &&
      existing.action === change.action &&
      existing.remoteVersion >= change.remoteVersion &&
      existing.hasLocalChanges === change.hasLocalChanges &&
      (!change.latest || existing.latest)
    ) {
      return;
    }
    host.remoteChangeRef.current = change;
    host.setRemoteChange(change);
    host.setHint("");
  };

  const detectLocalChanges = async (pageId: string): Promise<boolean> => {
    if (host.draftDirtyRef.current) {
      return true;
    }
    const base = host.baseRef.current;
    const editor = host.editorPageRef.current === pageId ? host.editorRef.current : null;
    if (!editor || !base || base.id !== pageId) {
      return false;
    }
    const live = await trySaveEditor(editor);
    if (!live || host.pageRef.current?.id !== pageId) {
      return host.draftDirtyRef.current;
    }
    return !sameDocument(live, base.body);
  };

  host.handleDocumentSocketEvent = async (event) => {
    const active = host.sessionRef.current;
    if (!active) {
      return;
    }
    const { action, item } = event;
    if (item.clientId && item.clientId === editorClientId()) {
      return;
    }
    if (item.version > 0 && host.selfVersionsRef.current.get(item.id)?.has(item.version)) {
      return;
    }

    const current = host.pageRef.current;
    if (!current || current.id !== item.id) {
      if (action === "updated") {
        const exists = host.nodes.some((node) => node.id === item.id);
        if (exists) {
          host.setNodes((prev) =>
            prev.map((node) =>
              node.id === item.id
                ? {
                    ...node,
                    title: item.title || node.title,
                    parentId: item.parentId,
                    teamId: item.teamId,
                    updatedAt: item.updatedAt || node.updatedAt,
                    version: item.version || node.version,
                  }
                : node,
            ),
          );
        } else {
          void host.refreshSidebar(active);
        }
      } else {
        void host.refreshSidebar(active);
      }
      return;
    }

    const currentVersion =
      host.baseRef.current?.id === current.id
        ? host.baseRef.current.version
        : documentVersion(current);

    if (action === "deleted") {
      host.notifyRemoteChange({
        pageId: item.id,
        action: "deleted",
        title: item.title || current.title,
        currentVersion,
        remoteVersion: item.version || Date.now(),
        remoteUpdatedAt: item.updatedAt || new Date().toISOString(),
        hasLocalChanges: await detectLocalChanges(current.id),
      });
      void host.refreshSidebar(active);
      return;
    }

    if (action !== "updated") {
      return;
    }
    if (!isNewerVersion(item.version, currentVersion)) {
      return;
    }

    host.setNodes((prev) =>
      prev.map((node) =>
        node.id === item.id
          ? {
              ...node,
              title: item.title || node.title,
              parentId: item.parentId,
              teamId: item.teamId,
              updatedAt: item.updatedAt || node.updatedAt,
              version: item.version,
            }
          : node,
      ),
    );

    const hasLocalChanges = await detectLocalChanges(current.id);
    if (host.stale(active) || host.pageRef.current?.id !== item.id) {
      return;
    }
    host.notifyRemoteChange({
      pageId: item.id,
      action: "updated",
      title: item.title || current.title,
      currentVersion,
      remoteVersion: item.version,
      remoteUpdatedAt: item.updatedAt,
      hasLocalChanges,
    });
  };

  host.checkRemoteVersion = async (pageId: string) => {
    const active = host.sessionRef.current;
    const current = host.pageRef.current;
    if (!active || !current || current.id !== pageId) {
      return;
    }
    let latest;
    try {
      latest = await loadRemote(active, pageId);
    } catch {
      return;
    }
    if (host.stale(active) || host.pageRef.current?.id !== pageId) {
      return;
    }
    const base = host.baseRef.current;
    const currentVersion = base?.id === pageId ? base.version : documentVersion(current);
    const remoteVersion = documentVersion(latest);
    if (!isNewerVersion(remoteVersion, currentVersion)) {
      return;
    }
    if (base?.id === pageId && sameDocument(latest.body, base.body)) {
      host.baseRef.current = {
        ...base,
        updatedAt: latest.updatedAt,
        version: remoteVersion,
      };
      host.patchSidebarNode(latest);
      return;
    }
    const hasLocalChanges = await detectLocalChanges(pageId);
    if (host.stale(active) || host.pageRef.current?.id !== pageId) {
      return;
    }
    host.notifyRemoteChange({
      pageId,
      action: "updated",
      title: latest.title || current.title,
      currentVersion,
      remoteVersion,
      remoteUpdatedAt: latest.updatedAt,
      hasLocalChanges,
      latest,
    });
  };

  host.reloadRemoteChange = async () => {
    const active = host.sessionRef.current;
    const pending = host.remoteChangeRef.current;
    if (!active || !pending) {
      host.remoteChangeRef.current = null;
      host.setRemoteChange(null);
      return;
    }
    window.clearTimeout(host.saveTimer.current);
    try {
      const [latest, list] = await Promise.all([
        loadRemote(active, pending.pageId),
        listRemote(active).catch(() => null),
      ]);
      if (host.stale(active)) {
        return;
      }
      if (list) {
        host.setNodes(list);
      }
      const healed = list ? withLivePageLinks(latest, list) : latest;
      const version = documentVersion(healed);
      host.remoteChangeRef.current = null;
      host.setRemoteChange(null);
      host.ignoredVersionRef.current = null;
      host.baseRef.current = {
        id: healed.id,
        updatedAt: healed.updatedAt,
        version,
        body: healed.body,
      };
      await host.rememberClean(active, healed).catch(() => undefined);
      if (host.pageRef.current?.id === healed.id) {
        host.showRemote(healed, false);
      }
      host.setHint(host.t("collab.reloadedLatest"));
      host.setError("");
    } catch (err) {
      host.setError(err instanceof Error ? err.message : host.t("app.failedToLoadRemotePages"));
    }
  };

  host.mergeRemoteChange = async () => {
    const active = host.sessionRef.current;
    const pending = host.remoteChangeRef.current;
    const current = host.pageRef.current;
    if (!active || !pending || !current || current.id !== pending.pageId) {
      host.remoteChangeRef.current = null;
      host.setRemoteChange(null);
      return;
    }
    window.clearTimeout(host.saveTimer.current);
    try {
      const latest = await loadRemote(active, pending.pageId);
      if (host.stale(active) || host.pageRef.current?.id !== pending.pageId) {
        return;
      }
      const editor = host.editorPageRef.current === current.id ? host.editorRef.current : null;
      const localBody = (editor ? await trySaveEditor(editor) : null) ?? current.body;
      const baseBody =
        host.baseRef.current?.id === current.id ? host.baseRef.current.body : current.body;
      const result = mergeDocuments(baseBody, localBody, latest.body);
      host.remoteChangeRef.current = null;
      host.setRemoteChange(null);
      host.ignoredVersionRef.current = null;

      if (result.conflicts.length > 0) {
        const found = {
          mine: { ...current, body: localBody, title: titleFromBody(localBody) },
          latest,
          result,
        };
        host.conflictRef.current = found;
        host.setConflict(found);
        host.setHint("");
        return;
      }

      const mergedBody = result.build({}, "ours");
      const mergedPage = {
        ...latest,
        body: mergedBody,
        title: titleFromBody(mergedBody),
      };
      host.baseRef.current = {
        id: latest.id,
        updatedAt: latest.updatedAt,
        version: documentVersion(latest),
        body: latest.body,
      };
      if (sameDocument(mergedBody, latest.body)) {
        await host.rememberClean(active, latest).catch(() => undefined);
        host.showRemote(latest, false);
        host.setHint(host.t("collab.reloadedLatest"));
        return;
      }
      host.showRemote(mergedPage, true);
      host.setHint(host.t("app.saving"));
      await host.persist(mergedPage);
    } catch (err) {
      host.setError(err instanceof Error ? err.message : host.t("app.failedToSave"));
    }
  };

  host.dismissRemoteChange = () => {
    const pending = host.remoteChangeRef.current;
    if (pending) {
      host.ignoredVersionRef.current = {
        pageId: pending.pageId,
        version: pending.remoteVersion,
      };
    }
    host.remoteChangeRef.current = null;
    host.setRemoteChange(null);
  };

  host.leaveDeletedPage = async () => {
    const active = host.sessionRef.current;
    host.remoteChangeRef.current = null;
    host.setRemoteChange(null);
    host.ignoredVersionRef.current = null;
    host.draftDirtyRef.current = false;
    host.setPage(null);
    if (active) {
      await host.refreshRemote(active, null, "replace");
    }
  };
}

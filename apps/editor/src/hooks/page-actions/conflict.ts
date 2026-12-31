import type { EditorJsBlock } from "@myblog/shared";
import { sameDocument, type ConflictChoice } from "@/lib/document/merge";
import { documentVersion } from "@/lib/document/version";
import { titleFromBody } from "@/store/localStore";
import type { PageActionHost } from "./types";

export function bindPageConflict(host: PageActionHost) {
  host.resolveConflict = async (choices: Record<string, ConflictChoice>, ai: Record<string, EditorJsBlock> = {}) => {
    const found = host.conflictRef.current;
    if (!found) {
      return;
    }
    host.conflictRef.current = null;
    host.setConflict(null);
    const body = found.result.build(choices, "ours", ai);
    const next = { ...found.mine, body, title: titleFromBody(body) };
    host.baseRef.current = {
      id: found.latest.id,
      updatedAt: found.latest.updatedAt,
      version: documentVersion(found.latest),
      body: found.latest.body,
    };
    const viewing = host.pageRef.current?.id === next.id;
    if (sameDocument(body, found.latest.body)) {
      if (viewing) {
        host.showRemote(found.latest, false);
      }
      host.setHint(host.t("app.saved"));
      return;
    }
    if (viewing) {
      host.showRemote(next, true);
    }
    host.setHint(host.t("app.saving"));
    await host.persist(next);
  };
}

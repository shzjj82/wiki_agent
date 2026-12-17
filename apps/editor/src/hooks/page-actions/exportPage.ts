import { setAppLocale } from "@/i18n";
import type { ExportFormat } from "@/lib/document/export";
import { trySaveEditor } from "@/lib/document/insertBlocks";
import { openLocateUrl, runLocate } from "@/lib/locate/run";
import { textInPage } from "@/lib/locate/target";
import { loadLocal, titleFromBody } from "@/store/localStore";
import { loadRemote } from "@/store/remoteStore";
import type { PageActionHost } from "./types";

export function bindPageExport(host: PageActionHost) {
  host.exportPage = async (id, format: ExportFormat) => {
    host.setError("");
    try {
      let body;
      if (host.page?.id === id && host.editorRef.current) {
        body = (await trySaveEditor(host.editorRef.current)) ?? undefined;
      } else if (host.session) {
        body = (await loadRemote(host.session, id)).body;
      } else {
        body = loadLocal(id)?.body;
      }
      if (!body) {
        throw new Error(host.t("app.pageNotFound"));
      }
      const { exportDocument } = await import("@/lib/document/export");
      await exportDocument(format, titleFromBody(body), body);
    } catch (err) {
      host.setError(err instanceof Error ? err.message : host.t("app.exportFailed"));
    }
  };

  host.locate = async (target) => {
    await runLocate(target, {
      openPage: (pageId, history) => host.openPage(pageId, history),
      revealText: (text) => host.setReveal({ text, nonce: Date.now() }),
      openUrl: openLocateUrl,
    });
  };

  host.revealPage = async (id, query) => {
    await host.locate(textInPage(id, query));
  };

  host.switchLocale = async (locale) => {
    const current = host.pageRef.current;
    if (current && host.editorRef.current) {
      window.clearTimeout(host.saveTimer.current);
      const body = await trySaveEditor(host.editorRef.current);
      if (body && !(await host.persist({ ...current, body, title: titleFromBody(body) }))) {
        return;
      }
    }
    await setAppLocale(locale);
    host.setHint("");
    host.setError("");
  };
}

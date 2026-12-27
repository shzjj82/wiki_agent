import type { EditorJsBlock } from "@myblog/shared";
import { imageBlockData } from "@/components/editor/block-editor/tools/ImageBlockTool";
import type { ImportChoice } from "@/components/editor/import";
import { fileKind, isImageFile } from "@/lib/document/fileKinds";
import { importSpreadsheet, importVideo, importWord, mergeImported, readInsertable } from "@/lib/document/import";
import { insertEditorBlocksAt, trySaveEditor } from "@/lib/document/insertBlocks";
import { promoteAttachment, saveAttachment } from "@/store/fileStore";
import type { PageActionHost } from "./types";

export function bindPageImportDrop(host: PageActionHost) {
  host.readImport = async (file) => {
    if (host.readOnlyRef.current) {
      host.setError(host.t("app.readOnlyPage"));
      return;
    }
    host.setError("");
    host.setPendingDrop({ file, index: null });
    host.setImportOpen(true);
  };

  host.closeImport = () => {
    if (host.importBusy) {
      return;
    }
    host.setImportOpen(false);
    host.setPendingDrop(null);
  };

  host.uploadFile = async (file) => {
    const { data, localOnly } = await saveAttachment(host.session, file);
    if (localOnly) {
      host.setHint(host.t("attachment.savedLocally"));
    }
    return data;
  };

  host.confirmDeleteFile = (name) => {
    return new Promise((resolve) => host.setFileDeleteAsk({ name, resolve }));
  };

  host.answerDeleteFile = (ok) => {
    host.fileDeleteAsk?.resolve(ok);
    host.setFileDeleteAsk(null);
  };

  host.promoteViewing = async (blob) => {
    const current = host.viewing;
    if (!host.session || !current || current.data.source !== "local") {
      return;
    }
    const next = await promoteAttachment(host.session, current.data, blob).catch(() => null);
    if (next) {
      current.replace(next);
      host.setHint(host.t("attachment.promoted"));
    }
  };

  host.dropIndex = (point) => {
    const editor = host.editorRef.current;
    if (!editor) {
      return 0;
    }
    const total = editor.blocks.getBlocksCount();
    const floor = editor.blocks.getBlockByIndex(0)?.name === "header" ? 1 : 0;
    const target = point ? document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>(".ce-block") : null;
    const blocks = Array.from(document.querySelectorAll<HTMLElement>(".notion-editor .ce-block"));
    const at = target ? blocks.indexOf(target) : -1;
    if (at < 0) {
      return total;
    }
    const rect = target!.getBoundingClientRect();
    return Math.max(floor, point!.y > rect.top + rect.height / 2 ? at + 1 : at);
  };

  host.insertDropped = async (files, index) => {
    const editor = host.editorRef.current;
    if (!editor) {
      return;
    }
    const blocks: EditorJsBlock[] = [];
    const skipped: string[] = [];
    host.setHint(host.t("attachment.processing"));
    try {
      for (const file of files) {
        const content = await readInsertable(file);
        if (isImageFile(file)) {
          blocks.push({ type: "image", data: imageBlockData(await host.uploadFile(file)) });
        } else if (content) {
          blocks.push(...content);
        } else if (fileKind(file.name)) {
          blocks.push({ type: "attachment", data: await host.uploadFile(file) });
        } else {
          skipped.push(file.name);
        }
      }
      await insertEditorBlocksAt(editor, blocks, index);
      host.setHint("");
      if (skipped.length > 0) {
        host.setError(host.t("attachment.unsupported", { name: skipped.join(host.t("common.listSeparator")) }));
      }
    } catch (err) {
      host.setHint("");
      host.setError(err instanceof Error ? err.message : host.t("attachment.uploadFailed"));
    }
  };

  host.applyImport = async (mode: ImportChoice) => {
    const current = host.pageRef.current;
    const drop = host.pendingDrop;
    if (!drop || !current) {
      return;
    }
    host.setImportBusy(true);
    host.setError("");
    try {
      if (mode === "attach") {
        await host.insertDropped([drop.file], drop.index ?? host.dropIndex(null));
      } else {
        const kind = fileKind(drop.file.name);
        const readable = await readInsertable(drop.file);
        const imported = readable
          ? {
              name: drop.file.name.replace(/\.[^.]+$/, "").trim() || host.t("document.importedDocument"),
              blocks: readable,
            }
          : kind === "excel"
            ? await importSpreadsheet(drop.file)
            : kind === "video"
              ? await importVideo(drop.file, host.uploadFile)
              : await importWord(drop.file, host.uploadFile);
        if (!imported.blocks.length) {
          throw new Error(host.t("document.emptyImport"));
        }
        const body = (await trySaveEditor(host.editorRef.current)) ?? current.body;
        host.onEdit(mergeImported(mode, body, imported));
        host.setEditorEpoch((value) => value + 1);
      }
      host.setImportOpen(false);
      host.setPendingDrop(null);
    } catch (err) {
      host.setError(err instanceof Error ? err.message : host.t("app.importFailed"));
    } finally {
      host.setImportBusy(false);
    }
  };

  host.dropFiles = async (files, point) => {
    host.setError("");
    if (host.pageRef.current && host.editorRef.current && host.readOnlyRef.current) {
      host.setError(host.t("app.readOnlyPage"));
      return;
    }
    if (!host.pageRef.current || !host.editorRef.current) {
      host.setQueuedDrop(files);
      await host.createPage(null);
      return;
    }
    const index = host.dropIndex(point);
    const [single] = files;
    const kind = single && files.length === 1 ? fileKind(single.name) : null;
    if (single && (kind === "word" || kind === "excel" || kind === "video")) {
      host.setPendingDrop({ file: single, index });
      host.setImportOpen(true);
      return;
    }
    await host.insertDropped(files, index);
  };
}

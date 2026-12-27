import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import EditorJS from "@editorjs/editorjs";
import type { EditorJsDocument } from "@myblog/shared";
import { bindClearFormattingShortcut, normalizeColorMarks } from "./tools/FormatInlineTool";
import { bindCommentMarks } from "./tools/CommentInlineTool";
import { editorI18n } from "./editorI18n";
import { createEditorTools, type EditorToolHost } from "./editorTools";
import { bindEditingGuards } from "./history/editingGuards";
import { snapshotHistoryCaret } from "./history/historyCaret";
import type { HistoryCaret } from "./history/useDocHistory";
import { bindSpellcheck } from "./spell/spellcheck";
import { bindSelectionHighlight } from "./format/selectionHighlight";
import { bindToolbarAnchor } from "./toolbar/toolbarPlace";
import { bindSettingsDragGuard, bindSlashMenu } from "./toolbar/toolbarSlash";
import { bindInlineToolbarLayout } from "./toolbar/toolbarConvert";
import { revealText } from "./revealText";
import { bindPaste, type PastePlace } from "./paste/paste";
import { BULK_FLUSH_EVENT, isBulkInserting } from "@/lib/document/insertChunks";
import { classifyLink, openLink } from "@/lib/openLink";
import type { useDocHistory } from "./history/useDocHistory";

const CHANGE_SAVE_MS = 160;

export type EditorHost = EditorToolHost & {
  holderRef: MutableRefObject<HTMLDivElement | null>;
  initialRef: MutableRefObject<EditorJsDocument>;
  readOnly: boolean;
  isMobile: boolean;
  readyRef: MutableRefObject<boolean>;
  editorInstanceRef: MutableRefObject<EditorJS | null>;
  history: ReturnType<typeof useDocHistory>;
  blockCountRef: MutableRefObject<number>;
  setReady: Dispatch<SetStateAction<boolean>>;
  onReadyRef: MutableRefObject<((editor: EditorJS | null) => void) | undefined>;
  revealRef: MutableRefObject<{ text: string; nonce: number } | null | undefined>;
  dirtyIdsRef: MutableRefObject<Set<string>>;
  changeTimerRef: MutableRefObject<number>;
  applyingRef: MutableRefObject<boolean>;
  onChangeRef: MutableRefObject<(document: EditorJsDocument, pageId?: string) => void>;
  caretBeforeEditRef: MutableRefObject<HistoryCaret | null>;
  setRemovedToast: Dispatch<SetStateAction<{ count: number } | null>>;
  toastTimerRef: MutableRefObject<number>;
  readOnlyRef: MutableRefObject<boolean>;
  onImagePasteRef: MutableRefObject<(files: File[], place: PastePlace) => void>;
  onHistoryRef: MutableRefObject<((api: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean } | null) => void) | undefined>;
};

export function collectDirtyBlockIds(event: unknown): string[] {
  const list = Array.isArray(event) ? event : event ? [event] : [];
  const ids: string[] = [];
  for (const item of list) {
    const target = (item as { detail?: { target?: { id?: string } } } | null)?.detail?.target;
    const id = target?.id;
    if (id) {
      ids.push(id);
    }
  }
  return ids;
}

export function mountBlockEditor(host: EditorHost): (() => void) | undefined {
  const holder = host.holderRef.current;
  if (!holder) {
    return;
  }
  let alive = true;
  let saveSeq = 0;
  let saveChain = Promise.resolve();
  let pendingStructural = false;
  const instancePageId = host.pageIdRef.current;
  let editorApi: { saver?: { save?: () => Promise<unknown> }; blocks: EditorJS["blocks"] } | null = null;
  const flushChange = () => {
    if (!alive) {
      return;
    }
    const api = editorApi;
    window.clearTimeout(host.changeTimerRef.current);
    host.changeTimerRef.current = 0;
    normalizeColorMarks(holder);
    const save =
      typeof api?.saver?.save === "function"
        ? () => api.saver!.save!()
        : typeof editor.save === "function"
          ? () => editor.save()
          : null;
    if (!save) {
      return;
    }
    const dirtyIds = host.dirtyIdsRef.current;
    host.dirtyIdsRef.current = new Set();
    const seq = ++saveSeq;
    const applying = host.applyingRef.current;
    const structural = pendingStructural;
    pendingStructural = false;
    const pageId = instancePageId;
    saveChain = saveChain
      .then(() => save())
      .then((raw) => {
        if (seq !== saveSeq) {
          return;
        }
        const saved = raw as EditorJsDocument;
        host.onChangeRef.current(saved, pageId);
        // 撤销 / 重做是我们自己写回去的，不能又记一笔
        if (!applying) {
          host.history.commit(
            saved,
            snapshotHistoryCaret((api ?? editor) as EditorJS, host.holderRef.current),
            host.caretBeforeEditRef.current,
            // 结构变了时全量重算指纹，避免漏块
            structural ? null : dirtyIds,
          );
          host.caretBeforeEditRef.current = null;
          const before = host.blockCountRef.current;
          const after = saved.blocks.length;
          host.blockCountRef.current = after;
          // 块变少了就是删除：弹一条「撤销」，底栏收起来也还能救回来
          if (after < before) {
            host.setRemovedToast({ count: before - after });
            window.clearTimeout(host.toastTimerRef.current);
            host.toastTimerRef.current = window.setTimeout(() => host.setRemovedToast(null), 6000);
          }
        } else {
          host.blockCountRef.current = saved.blocks.length;
        }
      })
      .catch(() => undefined);
  };
  const editor = new EditorJS({
    holder,
    data: host.initialRef.current,
    readOnly: host.readOnly,
    // 移动端 / 嵌入态不自动聚焦，避免弹层一开就抢键盘
    autofocus: !host.readOnly && !host.isMobile && !host.embed,
    minHeight: host.embed ? 80 : 40,
    placeholder: host.t(host.isMobile ? "blockEditor.placeholderShort" : "blockEditor.placeholder"),
    i18n: editorI18n(),
    tools: createEditorTools({
      inlineToolbar: host.inlineToolbar,
      embed: host.embed,
      snapshot: host.snapshot,
      t: host.t,
      readColorStyleRef: host.readColorStyleRef,
      linkPagesRef: host.linkPagesRef,
      pageIdRef: host.pageIdRef,
      onTodoDetailRef: host.onTodoDetailRef,
      confirmRemoveRef: host.confirmRemoveRef,
      onAskRef: host.onAskRef,
      onOpenRef: host.onOpenRef,
      resolveTitleRef: host.resolveTitleRef,
      onCreateRef: host.onCreateRef,
      onUploadRef: host.onUploadRef,
      onOpenFileRef: host.onOpenFileRef,
      onConfirmDeleteRef: host.onConfirmDeleteRef,
      onAiRef: host.onAiRef,
    }),
    onReady() {
      host.readyRef.current = true;
      host.editorInstanceRef.current = editor;
      // 打开时的内容就是历史起点：撤销不会撤到上一页去
      host.history.reset(host.initialRef.current);
      normalizeColorMarks(holder);
      host.blockCountRef.current = editor.blocks.getBlocksCount();
      host.setReady(true);
      host.onReadyRef.current?.(editor);
      const pending = host.revealRef.current;
      if (pending?.text) {
        window.setTimeout(() => revealText(holder, pending.text), 60);
      }
    },
    onChange(api, event) {
      if (!alive) {
        return;
      }
      editorApi = api;
      const count = api.blocks.getBlocksCount();
      const structural = count !== host.blockCountRef.current;
      if (structural) {
        pendingStructural = true;
      }
      // Editor.js 会告诉哪些块变了：指纹只重算这些，避免每次 stringify 全文
      for (const id of collectDirtyBlockIds(event)) {
        host.dirtyIdsRef.current.add(id);
      }
      // 超长粘贴分片插入期间先不整页 save，插完再 flush 一次
      if (isBulkInserting(holder)) {
        return;
      }
      // 结构变化或撤销回放：立刻落盘；纯打字节流，少做昂贵的整篇 save
      if (structural || host.applyingRef.current) {
        flushChange();
        return;
      }
      window.clearTimeout(host.changeTimerRef.current);
      host.changeTimerRef.current = window.setTimeout(flushChange, CHANGE_SAVE_MS);
    },
  });
  holder.addEventListener(BULK_FLUSH_EVENT, flushChange);

  const unbindGuards = bindEditingGuards(holder, editor);
  const rememberCaretBeforeEdit = () => {
    if (host.applyingRef.current || host.readOnlyRef.current) {
      return;
    }
    // 只记这一轮编辑开始前的位置；已经记过就别被后续按键覆盖
    if (host.caretBeforeEditRef.current) {
      return;
    }
    host.caretBeforeEditRef.current = snapshotHistoryCaret(editor, holder);
  };
  const onBeforeEditInput = (event: Event) => {
    if (!(event.target instanceof Node) || !holder.contains(event.target)) {
      return;
    }
    rememberCaretBeforeEdit();
  };
  const onBeforeEditKey = (event: KeyboardEvent) => {
    if (!(event.target instanceof Node) || !holder.contains(event.target)) {
      return;
    }
    if (event.isComposing || event.keyCode === 229) {
      return;
    }
    const changing =
      event.key.length === 1 ||
      event.key === "Backspace" ||
      event.key === "Delete" ||
      event.key === "Enter" ||
      ((event.metaKey || event.ctrlKey) && ["x", "v"].includes(event.key.toLowerCase()));
    if (changing) {
      rememberCaretBeforeEdit();
    }
  };
  const onCompositionStart = (event: Event) => {
    if (!(event.target instanceof Node) || !holder.contains(event.target)) {
      return;
    }
    rememberCaretBeforeEdit();
  };
  holder.addEventListener("beforeinput", onBeforeEditInput, true);
  holder.addEventListener("keydown", onBeforeEditKey, true);
  holder.addEventListener("compositionstart", onCompositionStart, true);
  const unbindToolbar = bindToolbarAnchor(holder);
  const unbindSlashMenu = bindSlashMenu(holder, editor);
  const unbindSettingsDrag = bindSettingsDragGuard(holder, editor);
  const unbindInlineLayout = bindInlineToolbarLayout(holder, () => editor.inlineToolbar.close());
  const unbindClearFormat = bindClearFormattingShortcut(holder);
  const unbindComments = bindCommentMarks(holder, () => host.readOnlyRef.current);
  const unbindSpellcheck = bindSpellcheck(holder);
  const unbindSelectionHighlight = bindSelectionHighlight(holder);
  const onLinkClick = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const anchor = target?.closest("a");
    if (!anchor || !holder.contains(anchor) || anchor.closest(".ce-link-panel")) {
      return;
    }
    const selection = document.getSelection();
    if (selection && !selection.isCollapsed) {
      return;
    }
    const page = anchor.getAttribute("data-page-id");
    if (page) {
      event.preventDefault();
      host.onOpenRef.current?.(page);
      return;
    }
    if (event.defaultPrevented) {
      return;
    }
    const href = anchor.getAttribute("href") ?? "";
    const action = classifyLink(href, window.location.href);
    if (action.type === "external" || action.type === "mailto") {
      event.preventDefault();
      void openLink(href);
    }
  };
  holder.addEventListener("click", onLinkClick);

  const unbindPaste = bindPaste(holder, editor, {
    isAlive: () => alive,
    isReadOnly: () => host.readOnlyRef.current,
    onImagePaste: (files, place) => host.onImagePasteRef.current(files, place),
  });

  let destroyed = false;
  const destroy = () => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    void editor.isReady.then(() => editor.destroy()).catch(() => undefined);
  };

  return () => {
    window.clearTimeout(host.changeTimerRef.current);
    host.changeTimerRef.current = 0;
    holder.removeEventListener(BULK_FLUSH_EVENT, flushChange);
    if (typeof editor.save === "function") {
      void editor.save().then((raw) => {
        if (!raw || !Array.isArray(raw.blocks)) {
          return;
        }
        host.onChangeRef.current(raw as EditorJsDocument, instancePageId);
      }).catch(() => undefined);
    }
    alive = false;
    unbindGuards();
    unbindToolbar();
    unbindSlashMenu();
    unbindSettingsDrag();
    unbindInlineLayout();
    unbindClearFormat();
    unbindComments();
    unbindSpellcheck();
    unbindSelectionHighlight();
    holder.removeEventListener("beforeinput", onBeforeEditInput, true);
    holder.removeEventListener("keydown", onBeforeEditKey, true);
    holder.removeEventListener("compositionstart", onCompositionStart, true);
    holder.removeEventListener("click", onLinkClick);
    unbindPaste();
    window.clearTimeout(host.toastTimerRef.current);
    host.onReadyRef.current?.(null);
    host.onHistoryRef.current?.(null);
    host.editorInstanceRef.current = null;
    host.setReady(false);
    destroy();
  };
}


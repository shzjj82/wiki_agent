import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import EditorJS from "@editorjs/editorjs";
import Delimiter from "@editorjs/delimiter";
import Header from "@editorjs/header";
import List from "@editorjs/list";
import Quote from "@editorjs/quote";
import Table from "@editorjs/table";
import type { EditorJsDocument } from "@myblog/shared";
import { AiAssistTriggerTool } from "./tools/AiAssistTriggerTool";
import { ColorBackgroundSlashTool, ColorTextSlashTool } from "./tools/ColorSlashTool";
import { AskAiInlineTool } from "./tools/AskAiInlineTool";
import { bindClearFormattingShortcut, ClearFormatInlineTool, normalizeColorMarks, TextColorInlineTool } from "./tools/FormatInlineTool";
import { BoldInlineTool, InlineCodeTool, StrikeInlineTool, UnderlineInlineTool } from "./tools/MarkInlineTool";
import CommentInlineTool, { bindCommentMarks } from "./tools/CommentInlineTool";
import { editorI18n } from "./editorI18n";
import { useTranslation } from "react-i18next";
import { t as translate } from "@/i18n";
import { useIsMobile } from "@/lib/useMediaQuery";
import { useVisualViewport } from "@/lib/useKeyboardInset";
import { LinkInlineTool, type LinkPage } from "./tools/LinkInlineTool";
import { PageLinkTool, type PageLinkData } from "./tools/PageLinkTool";
import { AttachmentTool } from "./tools/AttachmentTool";
import { ImageBlockTool } from "./tools/ImageBlockTool";
import { TodoBlockTool, type TodoBlockDetailRequest } from "./tools/TodoBlockTool";
import { VideoBlockTool } from "./tools/VideoBlockTool";
import { CodeBlockTool } from "./tools/CodeBlockTool";
import type { AttachmentData } from "@/store/fileStore";
import { bindEditingGuards } from "./editingGuards";
import { tryPatchHistoryDoc } from "./applyHistoryDoc";
import { applyHistoryCaret, snapshotHistoryCaret } from "./historyCaret";
import { bindSpellcheck } from "./spellcheck";
import { bindSelectionHighlight } from "./selectionHighlight";
import { menuIcons } from "./menuIcons";
import { bindInlineToolbarLayout, bindSettingsDragGuard, bindToolbarAnchor, blockIconKey } from "./toolbarAnchor";
import { revealText } from "./revealText";
import { useDocHistory, type HistoryApply, type HistoryCaret } from "./useDocHistory";
import { useColorStyle } from "./useColorStyle";
import { bindPaste, insertPastedImages, insertPastedText, pastePlace, type PastePlace } from "./paste";
import { ocrPlainText } from "./imagePaste";
import { recognizeImageUrls } from "@/lib/ai/client";
import { classifyLink, openLink } from "@/lib/openLink";
import { aiErrorMessage } from "@/lib/ai/chat";
import { HeadingOutline } from "@/components/heading-outline";
import { CommentSidebar } from "./commentRail";
import { isImportImage } from "@/lib/document/fileKinds";
import { BlockRemovedToast, MobileBlockBar } from "./MobileBlockBar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { readWidePage, subscribeWidePage } from "@/store/pageWidth";
import { cn } from "@/lib/utils";
import "./blockEditor.css";

/** 撤销 / 重做的对外接口：顶栏按钮和快捷键都在 App 里，靠它调到编辑器内部的历史栈 */
export type EditorHistoryApi = {
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
};

const inlineTools = ["bold", "italic", "underline", "strike", "inlineCode", "link", "textColor", "clearFormat", "comment", "askAi"];

/** page=文档页全功能；embed=嵌入详情等场景，不含子页面 / 待办 / AI */
export type BlockEditorVariant = "page" | "embed";

type Props = {
  doc: EditorJsDocument;
  pageId?: string;
  onChange: (document: EditorJsDocument) => void;
  onOpenPage?: (pageId: string) => void;
  onCreateChild?: () => Promise<PageLinkData>;
  resolvePageTitle?: (pageId: string) => string | undefined;
  /** 链接菜单要搜的页面，和侧栏是同一份 */
  linkPages?: LinkPage[];
  onReady?: (editor: EditorJS | null) => void;
  onAi?: (blockIndex: number) => void;
  onAskSelection?: (text: string) => void;
  onUploadFile?: (file: File) => Promise<AttachmentData>;
  onUploadError?: (message: string) => void;
  onOpenFile?: (data: AttachmentData, replace: (next: AttachmentData) => void) => void;
  onConfirmDeleteFile?: (name: string) => Promise<boolean>;
  /** 打开后定位到这段文字；nonce 变化时重新定位，同一页也能再次触发 */
  reveal?: { text: string; nonce: number } | null;
  readOnly?: boolean;
  /** 非移动端的撤销 / 重做按钮在顶栏，通过这个回调拿到编辑器里的历史栈 */
  onHistory?: (api: EditorHistoryApi | null) => void;
  /** 移动端底栏，紧挨撤销 / 重做，刷新当前页和左侧列表 */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** 移动端底栏挂载点（父级布局流里的一个空容器）；不传则不渲染底栏 */
  barSlot?: HTMLElement | null;
  /** 顶栏导入选了照片时打开「插入图片 / 识别文字」 */
  importImages?: { files: File[]; nonce: number } | null;
  variant?: BlockEditorVariant;
  className?: string;
  /** 待办块「添加 / 编辑」打开详情对话框 */
  onTodoDetail?: (request: TodoBlockDetailRequest) => void;
};

/** 从 Editor.js onChange 事件里抽出变更块 id，供历史指纹增量更新 */
function collectDirtyBlockIds(event: unknown): string[] {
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

export function BlockEditor({
  doc,
  pageId,
  onChange,
  onOpenPage,
  onCreateChild,
  resolvePageTitle,
  linkPages,
  onReady,
  onAi,
  onAskSelection,
  onUploadFile,
  onUploadError,
  onOpenFile,
  onConfirmDeleteFile,
  reveal,
  readOnly = false,
  onHistory,
  refreshing,
  onRefresh,
  barSlot,
  importImages,
  variant = "page",
  className,
  onTodoDetail,
}: Props) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const viewport = useVisualViewport();
  const { keyboardOpen } = viewport;
  const embed = variant === "embed";
  const [ready, setReady] = useState(false);
  const [wide, setWide] = useState(readWidePage);
  const [editing, setEditing] = useState(false);
  /** 当前块的样式（用于底栏高亮），取值与 blockIconKey 一致 */
  const [blockKind, setBlockKind] = useState("T");
  const editorInstanceRef = useRef<EditorJS | null>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const readyRef = useRef(false);
  /** 正在做块样式转换：这期间焦点丢失是正常现象，不算离开编辑器 */
  const switchingRef = useRef(false);
  const revealRef = useRef(reveal);
  revealRef.current = reveal;
  const onChangeRef = useRef(onChange);
  const onOpenRef = useRef(onOpenPage);
  const onCreateRef = useRef(onCreateChild);
  const resolveTitleRef = useRef(resolvePageTitle);
  const linkPagesRef = useRef(linkPages ?? []);
  const onReadyRef = useRef(onReady);
  const onAiRef = useRef(onAi);
  const onAskRef = useRef(onAskSelection);
  onChangeRef.current = onChange;
  onOpenRef.current = onOpenPage;
  onCreateRef.current = onCreateChild;
  resolveTitleRef.current = resolvePageTitle;
  linkPagesRef.current = linkPages ?? [];
  onReadyRef.current = onReady;
  onAiRef.current = onAi;
  onAskRef.current = onAskSelection;
  const onUploadRef = useRef(onUploadFile);
  const onUploadErrorRef = useRef(onUploadError);
  const onOpenFileRef = useRef(onOpenFile);
  onUploadRef.current = onUploadFile;
  onUploadErrorRef.current = onUploadError;
  onOpenFileRef.current = onOpenFile;
  const onConfirmDeleteRef = useRef(onConfirmDeleteFile);
  onConfirmDeleteRef.current = onConfirmDeleteFile;
  const pageIdRef = useRef(pageId);
  pageIdRef.current = pageId;
  const onTodoDetailRef = useRef(onTodoDetail);
  onTodoDetailRef.current = onTodoDetail;
  const [todoDeleteAsk, setTodoDeleteAsk] = useState<{ name: string; resolve: (ok: boolean) => void } | null>(null);
  const [imagePaste, setImagePaste] = useState<{
    files: File[];
    place: PastePlace;
    previewUrl: string;
    busy: boolean;
    /** 正在走哪一种识别，用来只让点过的那个按钮显示「识别中」 */
    busyFormat: "plain" | "markdown" | null;
    error: string;
  } | null>(null);
  const imagePasteRef = useRef(imagePaste);
  imagePasteRef.current = imagePaste;
  const onImagePasteRef = useRef<(files: File[], place: PastePlace) => void>(() => {});
  const confirmRemoveRef = useRef<(name: string) => Promise<boolean>>(async () => false);
  confirmRemoveRef.current = (name) => new Promise((resolve) => setTodoDeleteAsk({ name, resolve }));
  function answerRemoveTodo(ok: boolean) {
    todoDeleteAsk?.resolve(ok);
    setTodoDeleteAsk(null);
  }
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const initialRef = useRef(doc);
  const inlineToolbar = embed ? ["link", "bold", "italic", "underline", "strike", "inlineCode", "textColor", "clearFormat"] : inlineTools;
  const history = useDocHistory();
  const readColorStyle = useColorStyle();
  const readColorStyleRef = useRef(readColorStyle);
  readColorStyleRef.current = readColorStyle;
  /** 撤销 / 重做期间由我们自己渲染，别把这一次变更又记进历史栈 */
  const applyingRef = useRef(false);
  /** 动手改文档前的光标；开新撤销点时写进 past，撤回才能回到改之前那一处 */
  const caretBeforeEditRef = useRef<HistoryCaret | null>(null);
  const onHistoryRef = useRef(onHistory);
  onHistoryRef.current = onHistory;
  const undoRef = useRef<() => void>(() => {});
  const redoRef = useRef<() => void>(() => {});
  /** 刚删掉块时给的撤销提示：误删之后底栏可能已经收起，得有个不用找按钮的入口 */
  const [removedToast, setRemovedToast] = useState<{ count: number } | null>(null);
  const blockCountRef = useRef(doc.blocks?.length ?? 0);
  const toastTimerRef = useRef(0);
  /** 打字时节流全量 save；增删块立刻 save */
  const changeTimerRef = useRef(0);
  const CHANGE_SAVE_MS = 160;
  /** 节流窗口内累计脏块，避免只按最后一次 onChange 重算指纹 */
  const dirtyIdsRef = useRef<Set<string>>(new Set());

  const [widthMotion, setWidthMotion] = useState(false);
  useEffect(
    () =>
      subscribeWidePage((next) => {
        setWidthMotion(true);
        setWide(next);
      }),
    [],
  );

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) {
      return;
    }
    let alive = true;
    const editor = new EditorJS({
      holder,
      data: initialRef.current,
      readOnly,
      // 移动端 / 嵌入态不自动聚焦，避免弹层一开就抢键盘
      autofocus: !readOnly && !isMobile && !embed,
      minHeight: embed ? 80 : 40,
      placeholder: t("blockEditor.placeholder"),
      i18n: editorI18n(),
      tools: {
        bold: { class: BoldInlineTool as unknown as typeof Header },
        underline: { class: UnderlineInlineTool as unknown as typeof Header },
        strike: { class: StrikeInlineTool as unknown as typeof Header },
        inlineCode: { class: InlineCodeTool as unknown as typeof Header },
        textColor: {
          class: TextColorInlineTool as unknown as typeof Header,
          config: { readStyle: () => readColorStyleRef.current() },
        },
        clearFormat: { class: ClearFormatInlineTool as unknown as typeof Header },
        paragraph: {
          // 空段落是用户留的空行。默认校验会在保存时丢掉它们。
          config: { preserveBlank: true },
          toolbox: { icon: menuIcons.text },
        },
        link: {
          class: LinkInlineTool as unknown as typeof Header,
          config: {
            pages: () => linkPagesRef.current,
          },
        },
        header: {
          class: Header,
          inlineToolbar,
          config: { placeholder: t("blockEditor.heading"), levels: [1, 2, 3, 4], defaultLevel: 1 },
          toolbox: [
            { title: "Heading 1", icon: menuIcons.h1, data: { level: 1 } },
            { title: "Heading 2", icon: menuIcons.h2, data: { level: 2 } },
            { title: "Heading 3", icon: menuIcons.h3, data: { level: 3 } },
            { title: "Heading 4", icon: menuIcons.h4, data: { level: 4 } },
          ],
        },
        list: {
          class: List,
          inlineToolbar,
          toolbox: [
            { title: "Unordered List", icon: menuIcons.ul, data: { style: "unordered" } },
            { title: "Ordered List", icon: menuIcons.ol, data: { style: "ordered" } },
          ],
        },
        ...(embed
          ? {}
          : {
              todo: {
                class: TodoBlockTool as unknown as typeof Header,
                config: {
                  getPageId: () => pageIdRef.current ?? "",
                  onOpenDetail: (request: TodoBlockDetailRequest) => onTodoDetailRef.current?.(request),
                  confirmRemove: (name: string) => confirmRemoveRef.current(name),
                },
              },
            }),
        quote: {
          class: Quote,
          inlineToolbar,
          config: { quotePlaceholder: t("blockEditor.quote"), captionPlaceholder: t("blockEditor.caption") },
          toolbox: { icon: menuIcons.quote },
        },
        delimiter: {
          class: Delimiter,
          toolbox: { icon: menuIcons.line },
        },
        code: {
          class: CodeBlockTool as unknown as typeof Header,
        },
        table: {
          class: Table as unknown as typeof Header,
          inlineToolbar,
          toolbox: { icon: menuIcons.table },
        },
        ...(embed
          ? {}
          : {
              askAi: {
                class: AskAiInlineTool as unknown as typeof Header,
                config: {
                  onAsk: (text: string) => onAskRef.current?.(text),
                },
              },
              comment: {
                class: CommentInlineTool as unknown as typeof Header,
              },
              pageLink: {
                class: PageLinkTool as unknown as typeof Header,
                config: {
                  onOpen: (page: PageLinkData) => onOpenRef.current?.(page.pageId),
                  resolveTitle: (pageId: string) => resolveTitleRef.current?.(pageId),
                  createChild: () => {
                    const create = onCreateRef.current;
                    if (!create) {
                      return Promise.reject(new Error(translate("app.failedToCreatePage")));
                    }
                    return create();
                  },
                },
              },
            }),
        image: {
          class: ImageBlockTool as unknown as typeof Header,
          config: {
            upload: (file: File) => {
              const upload = onUploadRef.current;
              return upload ? upload(file) : Promise.reject(new Error(t("attachment.uploadFailed")));
            },
          },
        },
        video: {
          class: VideoBlockTool as unknown as typeof Header,
        },
        attachment: {
          class: AttachmentTool as unknown as typeof Header,
          config: {
            upload: (file: File) => {
              const upload = onUploadRef.current;
              return upload ? upload(file) : Promise.reject(new Error(t("attachment.uploadFailed")));
            },
            onOpen: (data: AttachmentData, replace: (next: AttachmentData) => void) => onOpenFileRef.current?.(data, replace),
            confirmDelete: (name: string) => onConfirmDeleteRef.current?.(name) ?? Promise.resolve(true),
          },
        },
        ...(embed
          ? {}
          : {
              aiAssist: {
                class: AiAssistTriggerTool as unknown as typeof Header,
                config: {
                  onInvoke: ({ blockIndex }: { blockIndex: number }) => onAiRef.current?.(blockIndex),
                },
              },
            }),
        colorText: {
          class: ColorTextSlashTool as unknown as typeof Header,
        },
        colorBackground: {
          class: ColorBackgroundSlashTool as unknown as typeof Header,
        },
      },
      onReady() {
        readyRef.current = true;
        editorInstanceRef.current = editor;
        // 打开时的内容就是历史起点：撤销不会撤到上一页去
        history.reset(initialRef.current);
        normalizeColorMarks(holder);
        blockCountRef.current = editor.blocks.getBlocksCount();
        setReady(true);
        onReadyRef.current?.(editor);
        const pending = revealRef.current;
        if (pending?.text) {
          window.setTimeout(() => revealText(holder, pending.text), 60);
        }
      },
      onChange(api, event) {
        if (!alive) {
          return;
        }
        const count = api.blocks.getBlocksCount();
        const structural = count !== blockCountRef.current;
        // Editor.js 会告诉哪些块变了：指纹只重算这些，避免每次 stringify 全文
        for (const id of collectDirtyBlockIds(event)) {
          dirtyIdsRef.current.add(id);
        }
        const flush = () => {
          window.clearTimeout(changeTimerRef.current);
          changeTimerRef.current = 0;
          normalizeColorMarks(holder);
          if (!alive || typeof api.saver?.save !== "function") {
            return;
          }
          const dirtyIds = dirtyIdsRef.current;
          dirtyIdsRef.current = new Set();
          void api.saver.save().then((raw) => {
            if (!alive) {
              return;
            }
            const saved = raw as EditorJsDocument;
            onChangeRef.current(saved);
            // 撤销 / 重做是我们自己写回去的，不能又记一笔
            if (!applyingRef.current) {
              history.commit(
                saved,
                snapshotHistoryCaret(editor, holderRef.current),
                caretBeforeEditRef.current,
                // 结构变了时全量重算指纹，避免漏块
                structural ? null : dirtyIds,
              );
              caretBeforeEditRef.current = null;
              const before = blockCountRef.current;
              const after = saved.blocks.length;
              blockCountRef.current = after;
              // 块变少了就是删除：弹一条「撤销」，底栏收起来也还能救回来
              if (after < before) {
                setRemovedToast({ count: before - after });
                window.clearTimeout(toastTimerRef.current);
                toastTimerRef.current = window.setTimeout(() => setRemovedToast(null), 6000);
              }
            } else {
              blockCountRef.current = saved.blocks.length;
            }
          }).catch(() => undefined);
        };
        // 结构变化或撤销回放：立刻落盘；纯打字节流，少做昂贵的整篇 save
        if (structural || applyingRef.current) {
          flush();
          return;
        }
        window.clearTimeout(changeTimerRef.current);
        changeTimerRef.current = window.setTimeout(flush, CHANGE_SAVE_MS);
      },
    });

    const unbindGuards = bindEditingGuards(holder, editor);
    const rememberCaretBeforeEdit = () => {
      if (applyingRef.current || readOnlyRef.current) {
        return;
      }
      // 只记这一轮编辑开始前的位置；已经记过就别被后续按键覆盖
      if (caretBeforeEditRef.current) {
        return;
      }
      caretBeforeEditRef.current = snapshotHistoryCaret(editor, holder);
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
    const unbindSettingsDrag = bindSettingsDragGuard(holder, editor);
    const unbindInlineLayout = bindInlineToolbarLayout(holder, () => editor.inlineToolbar.close());
    const unbindClearFormat = bindClearFormattingShortcut(holder);
    const unbindComments = bindCommentMarks(holder, () => readOnlyRef.current);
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
        onOpenRef.current?.(page);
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
      isReadOnly: () => readOnlyRef.current,
      onImagePaste: (files, place) => onImagePasteRef.current(files, place),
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
      alive = false;
      unbindGuards();
      unbindToolbar();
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
      window.clearTimeout(toastTimerRef.current);
      window.clearTimeout(changeTimerRef.current);
      changeTimerRef.current = 0;
      onReadyRef.current?.(null);
      onHistoryRef.current?.(null);
      editorInstanceRef.current = null;
      setReady(false);
      destroy();
    };
  }, []);

  /**
   * 兜底：键盘已经弹起、焦点也确实在编辑器里，但 focusin 没被捕获到时，
   * 底栏不该缺席（用户预期“键盘一弹就在键盘上方出现”）。
   */
  useEffect(() => {
    if (!keyboardOpen) {
      return;
    }
    const active = document.activeElement;
    if (active && holderRef.current?.contains(active)) {
      setEditing(true);
    }
  }, [keyboardOpen]);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder || !readyRef.current || !reveal?.text) {
      return;
    }
    const timer = window.setTimeout(() => revealText(holder, reveal.text), 60);
    return () => window.clearTimeout(timer);
  }, [reveal?.nonce, reveal?.text]);

  /** 把光标放回当前块。setToBlock 会同步更新 currentBlock，块菜单才知道对谁生效 */
  function focusCurrentBlock(): boolean {
    const editor = editorInstanceRef.current;
    if (!editor) {
      return false;
    }
    try {
      const current = editor.blocks.getCurrentBlockIndex();
      const target = current >= 0 ? current : editor.blocks.getBlocksCount() - 1;
      if (target < 0) {
        return false;
      }
      editor.caret.setToBlock(target, "end");
      return true;
    } catch {
      return false;
    }
  }

  /** 「+」：插入块。走 Editor.js 官方 API，比点 DOM 更稳（内部会先 moveAndOpen 定位工具栏） */
  function openBlockMenu() {
    const editor = editorInstanceRef.current;
    if (!editor || !focusCurrentBlock()) {
      return;
    }
    editor.toolbar.toggleToolbox(true);
  }

  /** 读当前块的样式，用于底栏高亮 */
  function refreshBlockKind() {
    const editor = editorInstanceRef.current;
    if (!editor) {
      return;
    }
    try {
      const index = editor.blocks.getCurrentBlockIndex();
      const block = index >= 0 ? editor.blocks.getBlockByIndex(index) : undefined;
      const next = block ? blockIconKey(block.holder) : "T";
      setBlockKind((prev) => (prev === next ? prev : next));
    } catch {
      setBlockKind((prev) => (prev === "T" ? prev : "T"));
    }
  }

  /** 底栏样式图标：直接把当前块转成目标类型（走官方 convert，文本由 conversionConfig 带过去） */
  function applyBlockStyle(tool: string, data?: Record<string, unknown>) {
    const editor = editorInstanceRef.current;
    if (!editor) {
      return;
    }
    try {
      const index = editor.blocks.getCurrentBlockIndex();
      const block = index >= 0 ? editor.blocks.getBlockByIndex(index) : undefined;
      if (!block) {
        return;
      }
      // 换块时旧块的 DOM 会被拿掉，焦点一定会短暂丢失；这段时间别让底栏以为用户收起了键盘
      switchingRef.current = true;
      void editor.blocks
        .convert(block.id, tool, data)
        .then((next) => {
          try {
            editor.caret.setToBlock(next.id, "end");
          } catch {
            /* 转换后光标放不回去就算了 */
          }
          switchingRef.current = false;
          setEditing(true);
          refreshBlockKind();
        })
        .catch(() => {
          switchingRef.current = false;
          setEditing(true);
        });
    } catch {
      switchingRef.current = false;
      /* 该类型不支持相互转换：保持原样 */
    }
  }

  /** ⋯：块操作（删除 / 上移 / 下移）。移动端行首的 ⋮ 已经隐藏，入口挪到底栏 */
  function openBlockSettings() {
    const editor = editorInstanceRef.current;
    if (!editor || !focusCurrentBlock()) {
      return;
    }
    editor.toolbar.toggleBlockSettings(true);
  }

  function restoreHistoryView(
    editor: EditorJS,
    holder: HTMLDivElement | null,
    scroller: HTMLElement | null,
    scrollTop: number,
    caret: HistoryCaret | null,
    /** 差分更新时滚动本来就不会被清掉，不必强行钉回 */
    pinScroll: boolean,
  ) {
    if (pinScroll && scroller) {
      scroller.scrollTop = scrollTop;
    }
    const target = applyHistoryCaret(editor, holder, caret);
    if (target < 0 || !scroller || !holder) {
      return;
    }
    const blockEl = holder.querySelectorAll<HTMLElement>(".ce-block")[target];
    if (!blockEl) {
      return;
    }
    const area = scroller.getBoundingClientRect();
    const box = blockEl.getBoundingClientRect();
    if (box.bottom < area.top + 48 || box.top > area.bottom - 48) {
      blockEl.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  /** 整页历史回放时盖一层 Element Plus 式遮罩 loading，并锁住红区高度 */
  function showHistoryLoading(root: HTMLElement | null, holder: HTMLElement | null) {
    if (!root) {
      return;
    }
    const redactor = holder?.querySelector<HTMLElement>(".codex-editor__redactor");
    const height = Math.max(redactor?.getBoundingClientRect().height ?? 0, root.getBoundingClientRect().height, 192);
    root.style.setProperty("--history-min-height", `${Math.round(height)}px`);
    root.classList.add("notion-editor--history-applying");
    let overlay = root.querySelector<HTMLElement>(":scope > .notion-editor__history-loading");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.className = "notion-editor__history-loading";
      overlay.setAttribute("role", "status");
      overlay.setAttribute("aria-live", "polite");
      const body = document.createElement("div");
      body.className = "notion-editor__history-loading-body";
      const spinner = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      spinner.setAttribute("class", "notion-editor__history-loading-spinner");
      spinner.setAttribute("viewBox", "0 0 50 50");
      spinner.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      path.setAttribute("class", "path");
      path.setAttribute("cx", "25");
      path.setAttribute("cy", "25");
      path.setAttribute("r", "20");
      spinner.append(path);
      const label = document.createElement("p");
      label.className = "notion-editor__history-loading-text";
      label.textContent = t("app.historyRestoring");
      body.append(spinner, label);
      overlay.append(body);
      root.append(overlay);
    } else {
      const label = overlay.querySelector(".notion-editor__history-loading-text");
      if (label) {
        label.textContent = t("app.historyRestoring");
      }
    }
  }

  function hideHistoryLoading(root: HTMLElement | null) {
    if (!root) {
      return;
    }
    root.classList.remove("notion-editor--history-applying");
    root.style.removeProperty("--history-min-height");
    root.querySelector(":scope > .notion-editor__history-loading")?.remove();
  }

  /** 撤销 / 重做：优先按块差分，只有复杂重排才整页 render（那才会闪） */
  function applyHistory(entry: HistoryApply | null) {
    const editor = editorInstanceRef.current;
    const holder = holderRef.current;
    if (!editor || !entry) {
      return;
    }
    const { doc: body, caret, from } = entry;
    const root = (holder?.closest(".notion-editor") as HTMLElement | null) ?? holder;
    const scroller = (holder?.closest(".ws-scrollbar") as HTMLElement | null) ?? null;
    const scrollTop = scroller?.scrollTop ?? 0;
    applyingRef.current = true;

    const finish = (didFullRender: boolean) => {
      applyingRef.current = false;
      hideHistoryLoading(root);
      // 差分撤回不必全页扫色标；整页 render 后 DOM 是新的，再归一化一次
      if (didFullRender && holder) {
        normalizeColorMarks(holder);
      }
      onChangeRef.current(body);
      blockCountRef.current = body.blocks.length;
      // update/replace 后要等一帧 DOM 挂稳，再按记录的偏移写选区
      requestAnimationFrame(() => {
        restoreHistoryView(editor, holder, scroller, scrollTop, caret, didFullRender);
        refreshBlockKind();
      });
    };

    void editor.isReady
      .then(async () => {
        const patched = await tryPatchHistoryDoc(editor, from, body, {
          fromMarks: entry.fromMarks,
          toMarks: entry.toMarks,
          fromShape: entry.fromShape,
          toShape: entry.toShape,
        });
        if (patched) {
          finish(false);
          return;
        }
        // 整页重绘会先清空再挂载：盖 loading，避免空白页
        showHistoryLoading(root, holder);
        if (scroller) {
          scroller.scrollTop = scrollTop;
        }
        await editor.render(body);
        if (scroller) {
          scroller.scrollTop = scrollTop;
        }
        finish(true);
      })
      .catch(() => {
        applyingRef.current = false;
        hideHistoryLoading(root);
      });
  }

  function handleUndo() {
    if (readOnlyRef.current) {
      return;
    }
    applyHistory(history.undo());
  }

  function handleRedo() {
    if (readOnlyRef.current) {
      return;
    }
    applyHistory(history.redo());
  }
  undoRef.current = handleUndo;
  redoRef.current = handleRedo;

  /** 顶栏按钮要知道现在能不能撤 / 能不能重做 */
  useEffect(() => {
    onHistoryRef.current?.({
      undo: () => undoRef.current(),
      redo: () => redoRef.current(),
      canUndo: history.canUndo,
      canRedo: history.canRedo,
    });
  }, [history.canUndo, history.canRedo]);

  function openImagePaste(files: File[], place: PastePlace) {
    if (imagePasteRef.current || files.length === 0) {
      return;
    }
    const previewUrl = URL.createObjectURL(files[0]!);
    const next = { files, place, previewUrl, busy: false, busyFormat: null, error: "" };
    imagePasteRef.current = next;
    setImagePaste(next);
  }
  onImagePasteRef.current = openImagePaste;

  const seenImages = useRef(0);
  useEffect(() => {
    if (!importImages || importImages.nonce === seenImages.current) {
      return;
    }
    seenImages.current = importImages.nonce;
    const editor = editorInstanceRef.current;
    const images = importImages.files.filter(isImportImage);
    if (!editor || !images.length) {
      return;
    }
    openImagePaste(images, pastePlace(editor));
  }, [importImages]);

  function closeImagePaste() {
    const current = imagePasteRef.current;
    if (!current || current.busy) {
      return;
    }
    URL.revokeObjectURL(current.previewUrl);
    imagePasteRef.current = null;
    setImagePaste(null);
  }

  function imagePasteError(error: unknown): string {
    const code = error instanceof Error ? error.message : "";
    if (code === "UNAUTHORIZED") {
      return t("imagePaste.needsLogin");
    }
    if (code === "OCR_NEEDS_REMOTE") {
      return t("imagePaste.needsRemote");
    }
    if (code === "AI_OCR_NOT_CONFIGURED") {
      return t("imagePaste.notConfigured");
    }
    if (code === "OCR_TIMEOUT" || code === "AI_TIMEOUT") {
      return t("imagePaste.timeout");
    }
    if (code === "OCR_EMPTY") {
      return t("imagePaste.empty");
    }
    const text = code ? aiErrorMessage(code) : "";
    return text || t("imagePaste.failed");
  }

  async function importPastedImage() {
    const ask = imagePasteRef.current;
    const editor = editorInstanceRef.current;
    const upload = onUploadRef.current;
    if (!ask || ask.busy) {
      return;
    }
    closeImagePaste();
    if (!editor || !upload) {
      return;
    }
    try {
      await insertPastedImages(editor, ask.files, upload, () => editorInstanceRef.current === editor, ask.place);
    } catch (error) {
      onUploadErrorRef.current?.(error instanceof Error ? error.message : t("attachment.uploadFailed"));
    }
  }

  async function importPastedText(format: "plain" | "markdown") {
    const ask = imagePasteRef.current;
    const editor = editorInstanceRef.current;
    const upload = onUploadRef.current;
    if (!ask || ask.busy || !editor || !upload) {
      return;
    }
    if (ask.files.length > 9) {
      const error = t("imagePaste.tooMany", { count: 9 });
      const next = { ...ask, error };
      imagePasteRef.current = next;
      setImagePaste(next);
      return;
    }
    const pending = { ...ask, busy: true, busyFormat: format, error: "" };
    imagePasteRef.current = pending;
    setImagePaste(pending);
    try {
      const urls: string[] = [];
      for (const file of ask.files) {
        const uploaded = await upload(file);
        const url = uploaded.url ?? "";
        if (!/^https?:\/\//i.test(url)) {
          throw new Error("OCR_NEEDS_REMOTE");
        }
        urls.push(url);
      }
      const text = ocrPlainText(await recognizeImageUrls(urls, format));
      if (editorInstanceRef.current !== editor) {
        return;
      }
      insertPastedText(editor, text, ask.place, format);
      URL.revokeObjectURL(ask.previewUrl);
      imagePasteRef.current = null;
      setImagePaste(null);
    } catch (error) {
      const current = imagePasteRef.current;
      if (!current || current.previewUrl !== ask.previewUrl) {
        return;
      }
      const next = { ...current, busy: false, error: imagePasteError(error) };
      imagePasteRef.current = next;
      setImagePaste(next);
    }
  }

  /** 呼出 AI */
  function openAi() {
    const editor = editorInstanceRef.current;
    if (!editor) {
      return;
    }
    let index: number;
    try {
      index = Math.max(0, editor.blocks.getCurrentBlockIndex());
    } catch {
      index = 0;
    }
    onAiRef.current?.(index);
  }

  /* 光标在块之间移动时刷新底栏的样式高亮 */
  useEffect(() => {
    const holder = holderRef.current;
    if (!holder || !ready) {
      return;
    }
    const refresh = () => refreshBlockKind();
    holder.addEventListener("keyup", refresh);
    holder.addEventListener("mouseup", refresh);
    holder.addEventListener("focusin", refresh);
    return () => {
      holder.removeEventListener("keyup", refresh);
      holder.removeEventListener("mouseup", refresh);
      holder.removeEventListener("focusin", refresh);
    };
  }, [ready]);

  /* 放在所有 useState 之后：压缩后如果提前引用会命中 TDZ（Cannot access before initialization） */
  const showBar = isMobile && ready && !readOnly && editing && Boolean(barSlot);
  /* 提示条贴着可视视口底部；键盘开着时让出底栏的高度 */
  const toastBottom = viewport.top + viewport.height - (keyboardOpen ? 56 : 16);

  return (
    <>
      <div
        className={cn(
          "notion-editor",
          embed
            ? "notion-editor--embed max-w-none"
            : cn(
                "mx-auto min-w-0 pt-4 pb-6 sm:pt-6 sm:pb-20",
                isMobile
                  ? "pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]"
                  : "px-4 sm:pr-6 sm:pl-20",
                wide && !isMobile ? "w-full max-w-full" : "max-w-3xl",
                widthMotion && "notion-editor--width-motion",
              ),
          className,
        )}
        onFocusCapture={() => setEditing(true)}
        onBlurCapture={(event) => {
          const next = event.relatedTarget as Node | null;
          // 换块过程中焦点必然短暂丢失，此时不能把底栏收起来（否则键盘会跟着掉）
          if (switchingRef.current) {
            return;
          }
          // 焦点落到底部工具栏（部分浏览器 pointerdown 兜不住）时不算离开编辑器
          if (!next || (!event.currentTarget.contains(next) && !barRef.current?.contains(next))) {
            setEditing(false);
          }
        }}
        ref={holderRef}
      />
      {!embed && !isMobile && ready ? <HeadingOutline root={holderRef.current} /> : null}
      {!embed && ready ? <CommentSidebar holder={holderRef.current} readOnly={readOnly} /> : null}
      <Dialog
        open={imagePaste !== null}
        onOpenChange={(open) => {
          if (!open) {
            closeImagePaste();
          }
        }}
      >
        <DialogContent
          className="sm:max-w-xl max-h-[min(92dvh,44rem)] overflow-y-auto"
          onEscapeKeyDown={(event) => {
            if (imagePaste?.busy) {
              event.preventDefault();
            }
          }}
          onPointerDownOutside={(event) => {
            if (imagePaste?.busy) {
              event.preventDefault();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("imagePaste.title")}</DialogTitle>
            <DialogDescription>
              {imagePaste && imagePaste.files.length > 1
                ? t("imagePaste.descriptionMany", { count: imagePaste.files.length })
                : t("imagePaste.description")}
            </DialogDescription>
          </DialogHeader>
          {imagePaste ? (
            <img src={imagePaste.previewUrl} alt="" className="max-h-[min(48vh,26rem)] w-full rounded-lg bg-muted object-contain" />
          ) : null}
          {imagePaste?.error ? <p className="text-destructive text-xs">{imagePaste.error}</p> : null}
          <DialogFooter className="flex-col items-stretch">
            <Button type="button" disabled={imagePaste?.busy} onClick={() => void importPastedImage()}>
              {t("imagePaste.asImage")}
            </Button>
            <Button type="button" variant="outline" disabled={imagePaste?.busy} onClick={() => void importPastedText("plain")}>
              {imagePaste?.busy && imagePaste.busyFormat === "plain" ? t("imagePaste.recognizing") : t("imagePaste.asText")}
            </Button>
            <Button type="button" variant="outline" disabled={imagePaste?.busy} onClick={() => void importPastedText("markdown")}>
              {imagePaste?.busy && imagePaste.busyFormat === "markdown" ? t("imagePaste.recognizing") : t("imagePaste.asFormatted")}
            </Button>
            <Button type="button" variant="ghost" disabled={imagePaste?.busy} onClick={closeImagePaste}>
              {t("common.cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={todoDeleteAsk !== null} onOpenChange={(open) => !open && answerRemoveTodo(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("todo.removeTitle")}</DialogTitle>
            <DialogDescription>{t("todo.removeConfirm", { name: todoDeleteAsk?.name ?? "" })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => answerRemoveTodo(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="button" className="bg-destructive text-white hover:bg-destructive/90" onClick={() => answerRemoveTodo(true)}>
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {removedToast && !readOnly
        ? createPortal(
            <BlockRemovedToast
              count={removedToast.count}
              top={toastBottom}
              onUndo={() => {
                setRemovedToast(null);
                window.clearTimeout(toastTimerRef.current);
                handleUndo();
              }}
              onClose={() => {
                setRemovedToast(null);
                window.clearTimeout(toastTimerRef.current);
              }}
            />,
            document.body,
          )
        : null}
      {showBar && barSlot
        ? createPortal(
            <MobileBlockBar
              barRef={barRef}
              keyboardOpen={keyboardOpen}
              embed={embed}
              blockKind={blockKind}
              canUndo={history.canUndo}
              canRedo={history.canRedo}
              onUndo={handleUndo}
              onRedo={handleRedo}
              refreshing={refreshing}
              onRefresh={onRefresh}
              onInsert={openBlockMenu}
              onStyle={applyBlockStyle}
              onAi={openAi}
              onSettings={openBlockSettings}
            />,
            barSlot,
          )
        : null}
    </>
  );
}

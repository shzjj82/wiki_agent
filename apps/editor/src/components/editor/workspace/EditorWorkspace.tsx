import type { MutableRefObject, ReactNode } from "react";
import { useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Cloud, Download, Ellipsis, FileOutput, HardDrive, List, Menu, Plug, Redo2, RefreshCw, Settings, Trash2, Undo2 } from "lucide-react";
import type { EditorJsDocument } from "@myblog/shared";
import type EditorJS from "@editorjs/editorjs";
import { BlockEditor, type EditorHistoryApi } from "@/components/editor/block-editor";
import { MobileIoSheet } from "@/components/editor/block-editor/chrome/MobileBlockBar";
import type { PageLinkData } from "@/components/editor/block-editor/tools/PageLinkTool";
import type { TodoBlockDetailRequest } from "@/components/editor/block-editor/tools/TodoBlockTool";
import { EmptyState } from "@/components/editor/empty-state";
import { OutlineSheet } from "@/components/editor/outline";
import { AppSettings } from "@/components/settings/app";
import { FileDropZone } from "@/components/editor/file-drop";
import { AttachFileIcon, FileTypeIcon } from "@/components/shared/file-type-icon";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { isDesktopShell } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useWorkspace, useWorkspaceStatus } from "@/layouts/workspace/context";
import { isImportImage, partitionImportFiles } from "@/lib/document/fileKinds";
import { IMPORT_ACCEPT, IMPORT_WORD_OR_IMAGE_ACCEPT } from "@/lib/document/import";
import type { ExportFormat } from "@/lib/document/export";
import type { AttachmentData } from "@/store/fileStore";
import type { EditorPage, PageNode } from "@/store/localStore";

const iconProps = { size: 16 };

function isMac() {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform + navigator.userAgent);
}

/** 和编辑器划词按钮同一套写法：Mac 用 ⌘，其它平台用 Ctrl */
function commandShortcut(chord: "undo" | "redo" | "refresh"): string | undefined {
  // 网页里 Cmd/Ctrl+R 是浏览器刷新，只有桌面端用它刷新当前文档
  if (chord === "refresh" && !isDesktopShell()) return undefined;
  if (isMac()) {
    if (chord === "undo") return "⌘ + Z";
    if (chord === "redo") return "⇧ + ⌘ + Z";
    return "⌘ + R";
  }
  if (chord === "undo") return "Ctrl + Z";
  if (chord === "redo") return "Ctrl + Y";
  return "Ctrl + R";
}

/** 悬停说明，外观对齐编辑器 .ct 提示：深色底、功能名、快捷键 */
function ActionTip({ label, shortcut, suppressed, children }: { label: string; shortcut?: string; suppressed?: boolean; children: ReactNode }) {
  return (
    <TooltipPrimitive.Root open={suppressed ? false : undefined}>
      <TooltipPrimitive.Trigger asChild>
        <span className="inline-flex [&_button:disabled]:pointer-events-auto">{children}</span>
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side="bottom"
          sideOffset={6}
          className="z-50 rounded-lg bg-foreground px-2.5 py-1.5 text-center text-xs leading-none tracking-wide text-background shadow-lg"
        >
          <div>{label}</div>
          {shortcut ? <div className="mt-0.5 opacity-60">{shortcut}</div> : null}
          <TooltipPrimitive.Arrow className="fill-foreground" width={8} height={8} />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

function MenuRow({
  icon,
  children,
  disabled,
  danger,
  onClick,
}: {
  icon?: ReactNode;
  children: ReactNode;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={cn(
        "flex h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm disabled:pointer-events-none disabled:opacity-50",
        danger ? "text-destructive hover:bg-destructive/10" : "hover:bg-muted",
      )}
      onClick={onClick}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}

type Props = {
  isMobile: boolean;
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
  remote: boolean;
  importInputRef: MutableRefObject<HTMLInputElement | null>;
  onImportFile: (file: File) => void;
  /** 等待同步到云端的本地页面数，0 时不显示同步按钮 */
  syncPending: number;
  onOpenSync: () => void;
  page: EditorPage | null;
  opening: boolean;
  emptyTeamId: string | null;
  emptyTeamName?: string;
  emptyTeamWritable: boolean;
  /** 从空团队回到刚才的页面 */
  onBackToPage?: () => void;
  pageReadOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  exportOpen: boolean;
  onExportOpen: (open: boolean) => void;
  onExport: (format: ExportFormat) => void;
  onDeletePage: () => void;
  onOpenWiki: () => void;
  /** 浮窗盖在正文右下角时，正文底部多留一段滚动空间 */
  chatOpen: boolean;
  workEnabled: boolean;
  onOpenWork: () => void;
  languageSwitch: ReactNode;
  mobileMenuOpen: boolean;
  onMobileMenu: (open: boolean) => void;
  onDrop: (files: File[], point: { x: number; y: number } | null) => void;
  nodes: PageNode[];
  editorEpoch: number;
  language: string;
  onEdit: (body: EditorJsDocument, pageId?: string) => void;
  onOpenPage: (id: string) => void;
  onCreateChild: () => Promise<PageLinkData>;
  resolvePageTitle: (pageId: string) => string | undefined;
  onEditorReady: (editor: EditorJS | null) => void;
  onAi: (index: number) => void;
  onAskSelection: (text: string) => void;
  onUploadFile: (file: File) => Promise<AttachmentData>;
  onUploadError: (message: string) => void;
  onOpenFile: (data: AttachmentData, replace: (next: AttachmentData) => void) => void;
  onConfirmDeleteFile: (name: string) => Promise<boolean>;
  onHistory: (api: EditorHistoryApi | null) => void;
  barSlot: HTMLDivElement | null;
  onBarSlot: (node: HTMLDivElement | null) => void;
  reveal: { text: string; nonce: number } | null;
  onTodoDetail: (request: TodoBlockDetailRequest) => void;
  onCreatePage: (parentId: string | null, teamId?: string | null) => void;
};

/** 顶栏和正文区。侧栏、登录和各种弹窗留在外壳里。 */
export function EditorWorkspace(props: Props) {
  const { t } = useTranslation();
  const { openMcp } = useWorkspace();
  const { hint, error } = useWorkspaceStatus();
  const {
    isMobile,
    sidebarOpen,
    onOpenSidebar,
    remote,
    importInputRef,
    onImportFile,
    syncPending,
    onOpenSync,
    page,
    opening,
    emptyTeamId,
    emptyTeamName,
    emptyTeamWritable,
    onBackToPage,
    pageReadOnly,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    refreshing,
    onRefresh,
    exportOpen,
    onExportOpen,
    onExport,
    onDeletePage,
    onOpenWiki,
    chatOpen,
    workEnabled,
    onOpenWork,
    languageSwitch,
    mobileMenuOpen,
    onMobileMenu,
    onDrop,
    nodes,
    editorEpoch,
    language,
    onEdit,
    onOpenPage,
    onCreateChild,
    resolvePageTitle,
    onEditorReady,
    onAi,
    onAskSelection,
    onUploadFile,
    onUploadError,
    onOpenFile,
    onConfirmDeleteFile,
    onHistory,
    barSlot,
    onBarSlot,
    reveal,
    onTodoDetail,
    onCreatePage,
  } = props;
  const blocked = !page || emptyTeamId !== null;
  const [ioMode, setIoMode] = useState<"export" | null>(null);
  const [outlineRoot, setOutlineRoot] = useState<HTMLElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const [importImages, setImportImages] = useState<{ files: File[]; nonce: number } | null>(null);
  const mobileImportRef = useRef<HTMLInputElement>(null);

  function takeMobileImport(files: File[]) {
    const { images, rest } = partitionImportFiles(files);
    if (images.length) {
      setImportImages({ files: images, nonce: Date.now() });
    }
    if (rest.length) {
      onDrop(rest, null);
    }
  }

  return (
    <TooltipPrimitive.Provider delayDuration={70}>
    <main ref={mainRef} className="flex h-full min-h-0 min-w-0 flex-col bg-background">
      <header
        className={cn(
          "flex shrink-0 items-center justify-between gap-2 border-b border-border/60 pb-1 text-xs text-muted-foreground md:gap-4 md:border-b-0 md:pb-0",
          isMobile
            ? "touch-none pt-[max(0.5rem,env(safe-area-inset-top))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]"
            : "px-3 pt-2 md:px-6 md:pt-3",
        )}
      >
        <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 md:gap-3">
          {isMobile ? (
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("app.openPageList")} aria-expanded={sidebarOpen} onClick={onOpenSidebar}>
              <Menu {...iconProps} />
            </Button>
          ) : null}
          <span className="inline-flex shrink-0 items-center gap-1.5">
            {remote ? <Cloud {...iconProps} size={14} /> : <HardDrive {...iconProps} size={14} />}
            <span className="hidden md:inline">{remote ? t("app.remote") : t("app.local")}</span>
          </span>
          <span className={cn("min-w-0 truncate", error && "text-destructive")}>{error || hint}</span>
        </span>
        <input
          ref={(node) => {
            importInputRef.current = node;
          }}
          type="file"
          accept={IMPORT_WORD_OR_IMAGE_ACCEPT}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) {
              return;
            }
            if (isImportImage(file)) {
              setImportImages({ files: [file], nonce: Date.now() });
              return;
            }
            onImportFile(file);
          }}
        />
          <span className="hidden shrink-0 items-center gap-2 md:inline-flex">
            {syncPending > 0 ? (
              <ActionTip label={t("common.syncLocalPages")}>
                <Button type="button" variant="outline" size="sm" onClick={onOpenSync}>
                  <Cloud {...iconProps} />
                  {t("common.syncLocalPages")} · {syncPending}
                </Button>
              </ActionTip>
            ) : null}
            <ActionTip label={t("app.undo")} shortcut={commandShortcut("undo")}>
              <Button type="button" variant="outline" size="icon" aria-label={t("app.undo")} disabled={blocked || pageReadOnly || !canUndo} onClick={onUndo}>
                <Undo2 {...iconProps} />
              </Button>
            </ActionTip>
            <ActionTip label={t("app.redo")} shortcut={commandShortcut("redo")}>
              <Button type="button" variant="outline" size="icon" aria-label={t("app.redo")} disabled={blocked || pageReadOnly || !canRedo} onClick={onRedo}>
                <Redo2 {...iconProps} />
              </Button>
            </ActionTip>
            <ActionTip label={t("app.refresh")} shortcut={commandShortcut("refresh")}>
              <Button type="button" variant="outline" size="icon" aria-label={t("app.refresh")} disabled={refreshing} onClick={onRefresh}>
                <RefreshCw {...iconProps} className={cn(refreshing && "animate-spin")} />
              </Button>
            </ActionTip>
            <ActionTip label={t("common.import")}>
              <Button type="button" variant="outline" size="sm" disabled={blocked || pageReadOnly} onClick={() => importInputRef.current?.click()}>
                <Download {...iconProps} />
                {t("common.import")}
              </Button>
            </ActionTip>
            <ActionTip label={t("app.export")} suppressed={exportOpen}>
            <Popover open={exportOpen} onOpenChange={onExportOpen}>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="sm" disabled={blocked}>
                  <FileOutput {...iconProps} />
                  {t("app.export")}
                </Button>
              </PopoverTrigger>
              <PopoverContent>
                {(["pdf", "word", "markdown"] as const).map((format) => (
                  <button
                    key={format}
                    type="button"
                    className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-muted"
                    onClick={() => {
                      onExportOpen(false);
                      if (page) onExport(format);
                    }}
                  >
                    {format === "markdown" ? <AttachFileIcon name="x.md" size={16} /> : <FileTypeIcon type={format} />}
                    {format === "pdf" ? t("common.exportPdf") : format === "word" ? t("common.exportWord") : t("common.exportMarkdown")}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
            </ActionTip>
            <ActionTip label={t("common.delete")}>
              <Button type="button" variant="outline" size="sm" disabled={blocked || pageReadOnly} onClick={onDeletePage}>
                <Trash2 {...iconProps} />
                {t("common.delete")}
              </Button>
            </ActionTip>
            <ActionTip label={t("wikiAsk.title")}>
              <Button type="button" variant="outline" size="icon" aria-label={t("wikiAsk.title")} onClick={onOpenWiki}>
                <span className="text-xs font-semibold leading-none tracking-wide">AI</span>
              </Button>
            </ActionTip>
            {workEnabled ? (
              <ActionTip label={t("work.title")}>
                <Button type="button" variant="outline" size="sm" aria-label={t("work.title")} onClick={onOpenWork}>
                  {t("work.title")}
                </Button>
              </ActionTip>
            ) : null}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 md:hidden">
            <ActionTip label={t("app.refresh")} shortcut={commandShortcut("refresh")}>
              <Button type="button" variant="outline" size="icon" aria-label={t("app.refresh")} disabled={refreshing} onClick={onRefresh}>
                <RefreshCw {...iconProps} className={cn(refreshing && "animate-spin")} />
              </Button>
            </ActionTip>
            <ActionTip label={t("app.moreActions")} suppressed={mobileMenuOpen}>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t("app.moreActions")}
              aria-expanded={mobileMenuOpen}
              onClick={() => onMobileMenu(true)}
            >
              <Ellipsis {...iconProps} />
            </Button>
            </ActionTip>
            {mobileMenuOpen ? (
              <Sheet open onOpenChange={onMobileMenu}>
                <SheetContent side="bottom">
                  <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-muted" />
                  <SheetTitle className="px-4 py-3 text-left">{t("app.moreActions")}</SheetTitle>
                  <SheetDescription className="sr-only">{t("app.moreActions")}</SheetDescription>
                  <div className="grid px-2 pb-2">
                    {syncPending > 0 ? (
                      <>
                        <MenuRow
                          icon={<Cloud {...iconProps} />}
                          onClick={() => {
                            onMobileMenu(false);
                            onOpenSync();
                          }}
                        >
                          {t("common.syncLocalPages")} · {syncPending}
                        </MenuRow>
                        <div className="mx-3 my-1 h-px bg-border" />
                      </>
                    ) : null}
                    <MenuRow
                      icon={<List {...iconProps} />}
                      disabled={blocked}
                      onClick={() => {
                        onMobileMenu(false);
                        setOutlineRoot(mainRef.current?.querySelector<HTMLElement>(".notion-editor") ?? null);
                      }}
                    >
                      {t("blockEditor.outline")}
                    </MenuRow>
                    <MenuRow
                      icon={<Download {...iconProps} />}
                      disabled={blocked || pageReadOnly}
                      onClick={() => {
                        mobileImportRef.current?.click();
                        onMobileMenu(false);
                      }}
                    >
                      {t("common.import")}
                    </MenuRow>
                    <MenuRow
                      icon={<FileOutput {...iconProps} />}
                      disabled={blocked}
                      onClick={() => {
                        onMobileMenu(false);
                        setIoMode("export");
                      }}
                    >
                      {t("app.export")}
                    </MenuRow>
                    <MenuRow
                      icon={<Trash2 {...iconProps} />}
                      danger
                      disabled={blocked || pageReadOnly}
                      onClick={() => {
                        onMobileMenu(false);
                        if (page) onDeletePage();
                      }}
                    >
                      {t("common.delete")}
                    </MenuRow>
                    <div className="mx-3 my-1 h-px bg-border" />
                    <MenuRow
                      icon={<Plug {...iconProps} />}
                      onClick={() => {
                        onMobileMenu(false);
                        openMcp();
                      }}
                    >
                      {t("mcpGuide.open")}
                    </MenuRow>
                    <MenuRow
                      icon={<Settings {...iconProps} />}
                      onClick={() => {
                        onMobileMenu(false);
                        setSettingsOpen(true);
                      }}
                    >
                      {t("preferences.open")}
                    </MenuRow>
                    <div className="flex h-11 items-center justify-between gap-2 px-3">
                      <span className="text-sm text-muted-foreground">{t("common.language")}</span>
                      {languageSwitch}
                    </div>
                  </div>
                </SheetContent>
              </Sheet>
            ) : null}
            <Button type="button" variant="outline" size="icon" aria-label={t("wikiAsk.title")} onClick={onOpenWiki}>
              <span className="text-xs font-semibold leading-none tracking-wide">AI</span>
            </Button>
            {workEnabled ? (
              <Button type="button" variant="outline" size="sm" aria-label={t("work.title")} onClick={onOpenWork}>
                {t("work.title")}
              </Button>
            ) : null}
          </span>
      </header>
      <FileDropZone hasPage={Boolean(page) && !emptyTeamId} className={cn("min-h-0 min-w-0 flex-1", chatOpen && "editor-chat-open")} onDrop={onDrop}>
        {emptyTeamId ? (
          <EmptyState hasPages={false} teamName={emptyTeamName} canCreate={emptyTeamWritable} onCreate={() => onCreatePage(null, emptyTeamId)} onBack={onBackToPage} />
        ) : opening ? (
          <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-muted-foreground">
            {t("app.openingDocument")}
          </div>
        ) : page ? (
          <BlockEditor
            key={`${remote ? "remote" : "local"}:${page.id}:${editorEpoch}:${language}:${pageReadOnly ? "ro" : "rw"}`}
            doc={page.body}
            pageId={page.id}
            readOnly={pageReadOnly}
            onChange={onEdit}
            onOpenPage={onOpenPage}
            onCreateChild={onCreateChild}
            resolvePageTitle={resolvePageTitle}
            linkPages={nodes}
            onReady={onEditorReady}
            onAi={onAi}
            onAskSelection={onAskSelection}
            onUploadFile={onUploadFile}
            onUploadError={onUploadError}
            onOpenFile={onOpenFile}
            onConfirmDeleteFile={onConfirmDeleteFile}
            onHistory={onHistory}
            refreshing={refreshing}
            onRefresh={onRefresh}
            barSlot={barSlot}
            importImages={importImages}
            reveal={reveal}
            onTodoDetail={onTodoDetail}
          />
        ) : (
          <EmptyState hasPages={nodes.length > 0} onCreate={() => onCreatePage(null)} />
        )}
      </FileDropZone>
      <div ref={onBarSlot} className="relative shrink-0" />
      {isMobile ? (
        <>
          <input
            ref={mobileImportRef}
            type="file"
            accept={IMPORT_ACCEPT}
            multiple
            className="sr-only"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              takeMobileImport(files);
            }}
          />
          {outlineRoot ? <OutlineSheet root={outlineRoot} onClose={() => setOutlineRoot(null)} /> : null}
          <AppSettings open={settingsOpen} onOpenChange={setSettingsOpen} />
          <MobileIoSheet
            mode={ioMode}
            onClose={() => setIoMode(null)}
            onExport={(format) => {
              if (page) onExport(format);
            }}
          />
        </>
      ) : null}
    </main>
    </TooltipPrimitive.Provider>
  );
}

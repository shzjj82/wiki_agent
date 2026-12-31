import { useEffect, useState } from "react";
import { History, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { imagePreviewOpen } from "@/components/shared/image-preview";
import { useTranslation } from "react-i18next";
import { useVisualViewport } from "@/hooks/useKeyboardInset";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { HistoryPanel } from "@/components/agents/chat/HistoryPanel";
import { useFloatingFrame, windowBox } from "./frame";
import { locateInPage, type LocateTarget } from "@/lib/locate/target";
import { ChatComposer } from "./composer";
import { ChatMessages } from "./messages";
import { ResizeHandle } from "./resize";
import { PendingSkills } from "./skills";
import { composerMenuOpen } from "./composerMenu";
import { McpConfirm } from "./mcp";
import { ModePicker } from "./modePicker";
import type { McpHost } from "./useMcp";
import { useWikiChat } from "./useWikiChat";
import "@/components/agents/chat/chat.css";

type Props = {
  open: boolean;
  focusToken: number;
  loggedIn: boolean;
  onClose: () => void;
  onLogin: () => void;
  onLocate?: (target: LocateTarget | null) => void;
  pageId?: string | null;
  mcpHost?: McpHost;
};

export function WikiChat({ open, focusToken, loggedIn, onClose, onLogin, onLocate, pageId, mcpHost }: Props) {
  const { t: tr } = useTranslation();
  const isMobile = useIsMobile();
  const viewport = useVisualViewport();
  const { frame, beginDrag, onDragMove, endDrag } = useFloatingFrame(open, focusToken);
  const chat = useWikiChat({ open, loggedIn, pageId, mcpHost });
  const [sheetPresent, setSheetPresent] = useState(open);
  const [sheetEntered, setSheetEntered] = useState(false);

  useEffect(() => {
    if (open) {
      setSheetPresent(true);
      const enter = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setSheetEntered(true));
      });
      return () => window.cancelAnimationFrame(enter);
    }
    setSheetEntered(false);
    if (!isMobile) {
      setSheetPresent(false);
      return;
    }
    const leave = window.setTimeout(() => setSheetPresent(false), 320);
    return () => window.clearTimeout(leave);
  }, [open, isMobile]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => chat.inputRef.current?.focus({ preventScroll: true }), 30);
    return () => window.clearTimeout(timer);
  }, [open, focusToken, chat.inputRef]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (imagePreviewOpen() || composerMenuOpen()) {
          return;
        }
        event.preventDefault();
        if (chat.historyOpen) {
          chat.setHistoryOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose, chat.historyOpen, chat.setHistoryOpen]);

  if (!sheetPresent) {
    return null;
  }

  const box = windowBox(frame, chat.historyOpen && !isMobile);
  const titleOf = mcpHost?.titleOf;

  return (
    <aside
      className={cn(
        "fixed z-50 flex flex-col overflow-hidden bg-background",
        isMobile
          ? "inset-x-0 w-full rounded-none border-0 shadow-none transition-transform duration-300 ease-out will-change-transform motion-reduce:transition-none"
          : "rounded-2xl border border-border/50 shadow-[0_18px_50px_rgb(0_0_0/0.14)]",
        isMobile && (sheetEntered ? "translate-y-0" : "translate-y-full"),
      )}
      style={
        isMobile
          ? { top: viewport.top, height: viewport.height }
          : { left: box.left, top: frame.y, width: box.width, height: frame.h }
      }
      onPointerMove={isMobile ? undefined : onDragMove}
      onPointerUp={isMobile ? undefined : endDrag}
      onPointerCancel={isMobile ? undefined : endDrag}
    >
      <header
        className={cn(
          "flex shrink-0 items-center gap-1 border-b border-border/40 px-3 py-2",
          !isMobile && "cursor-grab active:cursor-grabbing",
        )}
        onPointerDown={(event) => {
          if (isMobile || (event.target as HTMLElement).closest("button")) {
            return;
          }
          beginDrag(event, "move");
        }}
      >
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{tr("wikiAsk.title")}</span>
        <Button type="button" variant={chat.historyOpen ? "secondary" : "ghost"} size="icon" aria-label={tr("wikiAsk.history")} onClick={() => chat.setHistoryOpen((open) => !open)}>
          <History size={16} />
        </Button>
        <Button type="button" variant="ghost" size="icon" aria-label={tr("wikiAsk.close")} onClick={onClose}>
          <X size={16} />
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
      {chat.historyOpen && !isMobile ? (
        <HistoryPanel
          threads={chat.threads}
          activeId={chat.threadId}
          onNew={() => chat.startNewChat(isMobile)}
          onOpen={(id) => chat.openThread(id, isMobile)}
          onDelete={chat.removeThread}
        />
      ) : null}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ChatMessages
        bubbles={chat.bubbles}
        sending={chat.sending}
        replyingId={chat.replyingId}
        copiedId={chat.copiedId}
        onCopy={(item) => void chat.copyReply(item)}
        onRegenerate={chat.regenerate}
        titleOf={titleOf}
        onLocate={(target) => {
          if (isMobile && locateInPage(target)) {
            onClose();
            window.setTimeout(() => onLocate?.(target), 320);
            return;
          }
          onLocate?.(target);
        }}
      />

      {chat.desktop && chat.pendingSkills.length ? (
        <PendingSkills
          calls={chat.pendingSkills}
          onDeny={(call) => chat.setPendingSkills((prev) => prev.filter((item) => item !== call))}
          onAllow={(call, remember) => void chat.allowSkill(call, remember)}
        />
      ) : null}

      {chat.mcp.pending ? <McpConfirm key={chat.mcp.pending.id} call={chat.mcp.pending} titleOf={titleOf} onDecide={chat.mcp.decide} /> : null}

      <ChatComposer
        inputRef={chat.inputRef}
        fileRef={chat.fileRef}
        prompt={chat.prompt}
        attachments={chat.attachments}
        error={chat.error}
        loggedIn={loggedIn}
        sending={chat.sending}
        uploading={chat.uploading}
        canSend={chat.canSend}
        showHint={!isMobile}
        safeBottom={isMobile && !viewport.keyboardOpen}
        tools={
          chat.deepAvailable ? (
            <ModePicker
              model={chat.model}
              mode={chat.mode}
              reasoningEffort={chat.reasoningEffort}
              mobile={isMobile}
              disabled={chat.sending || !loggedIn}
              onChange={chat.setMode}
              onClosed={() => chat.inputRef.current?.focus({ preventScroll: true })}
            />
          ) : null
        }
        onStop={chat.stop}
        onPromptChange={chat.setPrompt}
        onRemoveAttachment={chat.revokeAttachment}
        onFiles={(files) => void chat.addFiles(files)}
        onSend={() => void chat.send()}
        onLogin={onLogin}
      />
      </div>
      </div>
      {!isMobile ? (
        <>
          <ResizeHandle corner="nw" label={tr("wikiAsk.resize")} onPointerDown={(event) => beginDrag(event, "nw")} />
          <ResizeHandle corner="ne" label={tr("wikiAsk.resize")} onPointerDown={(event) => beginDrag(event, "ne")} />
          <ResizeHandle corner="sw" label={tr("wikiAsk.resize")} onPointerDown={(event) => beginDrag(event, "sw")} />
          <ResizeHandle corner="se" label={tr("wikiAsk.resize")} onPointerDown={(event) => beginDrag(event, "se")} />
        </>
      ) : null}
      {isMobile ? (
        <>
          <button
            type="button"
            className={cn(
              "absolute inset-0 z-40 bg-foreground/25 backdrop-blur-[1px] transition-opacity duration-200 ease-out motion-reduce:transition-none",
              chat.historyOpen ? "opacity-100" : "pointer-events-none opacity-0",
            )}
            aria-label={tr("wikiAsk.close")}
            aria-hidden={!chat.historyOpen}
            tabIndex={chat.historyOpen ? 0 : -1}
            onClick={() => chat.setHistoryOpen(false)}
          />
          <div
            className={cn(
              "absolute inset-y-0 left-0 z-50 w-[min(84vw,320px)]",
              "transition-transform duration-200 ease-out will-change-transform motion-reduce:transition-none",
              chat.historyOpen ? "translate-x-0 shadow-[12px_0_32px_rgb(0_0_0/0.14)]" : "pointer-events-none -translate-x-full shadow-none",
            )}
            aria-hidden={!chat.historyOpen}
          >
            <HistoryPanel
              className={cn("bg-background", viewport.keyboardOpen ? undefined : "pb-[env(safe-area-inset-bottom)]")}
              threads={chat.threads}
              activeId={chat.threadId}
              onNew={() => chat.startNewChat(isMobile)}
              onOpen={(id) => chat.openThread(id, isMobile)}
              onDelete={chat.removeThread}
              width="100%"
            />
          </div>
        </>
      ) : null}
    </aside>
  );
}

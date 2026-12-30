import type { RefObject } from "react";
import { Paperclip, Send, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { PendingAttachments } from "@/components/shared/attachments";
import { AI_FILE_ACCEPT, type LocalAttachment } from "@/lib/ai/chat";
import { filesFromClipboard } from "@/lib/ai/publishAttachments";

export function ChatComposer({
  inputRef,
  fileRef,
  prompt,
  attachments,
  error,
  loggedIn,
  sending,
  uploading,
  canSend,
  showHint,
  safeBottom,
  mode,
  deepAvailable,
  onModeChange,
  onStop,
  onPromptChange,
  onRemoveAttachment,
  onFiles,
  onSend,
  onLogin,
}: {
  inputRef: RefObject<HTMLTextAreaElement>;
  fileRef: RefObject<HTMLInputElement>;
  prompt: string;
  attachments: LocalAttachment[];
  error: string;
  loggedIn: boolean;
  sending: boolean;
  uploading: boolean;
  canSend: boolean;
  showHint: boolean;
  /** 键盘收起时让出发送栏下的系统安全区 */
  safeBottom?: boolean;
  mode: "fast" | "deep";
  deepAvailable: boolean;
  onModeChange: (mode: "fast" | "deep") => void;
  onStop: () => void;
  onPromptChange: (value: string) => void;
  onRemoveAttachment: (id: string) => void;
  onFiles: (files: File[]) => void;
  onSend: () => void;
  onLogin: () => void;
}) {
  const { t: tr } = useTranslation();
  return (
    <form
      className="shrink-0 border-t border-border/30 px-3 pt-2"
      style={{ paddingBottom: safeBottom ? "max(0.75rem, env(safe-area-inset-bottom))" : "0.75rem" }}
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
    >
      {error ? <p className="text-destructive mb-2 text-xs">{error}</p> : null}
      {!loggedIn ? (
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-muted-foreground text-xs">{tr("wikiAsk.login")}</p>
          <Button type="button" size="sm" onClick={onLogin}>
            {tr("app.logIn")}
          </Button>
        </div>
      ) : null}
      <div className="rounded-2xl border border-border/40 bg-muted/20 px-2.5 pt-2.5 pb-2 focus-within:border-border/70">
        {attachments.length ? <PendingAttachments items={attachments} onRemove={onRemoveAttachment} className="pb-2" /> : null}
        <textarea
          ref={inputRef}
          rows={2}
          value={prompt}
          disabled={!loggedIn || sending}
          enterKeyHint="send"
          placeholder={tr("wikiAsk.placeholder")}
          aria-label={tr("wikiAsk.placeholder")}
          className="max-h-36 w-full resize-none bg-transparent px-2 py-1.5 text-base outline-none ring-0 focus:outline-none focus-visible:ring-0 md:text-sm"
          onChange={(event) => onPromptChange(event.target.value)}
          onPaste={(event) => {
            const files = filesFromClipboard(event.clipboardData);
            if (!files.length || !loggedIn || sending || uploading) {
              return;
            }
            event.preventDefault();
            onFiles(files);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onSend();
            }
          }}
        />
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex min-w-0 items-center gap-1">
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={`${AI_FILE_ACCEPT},.docx,.xlsx,.xls,.csv`}
            className="hidden"
            onChange={(event) => onFiles(Array.from(event.target.files ?? []))}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground focus-visible:border-transparent focus-visible:ring-0"
            disabled={!loggedIn || uploading}
            aria-label={tr("wikiAsk.attach")}
            onClick={() => fileRef.current?.click()}
          >
            <Paperclip size={16} />
          </Button>
          {deepAvailable ? (
            <div className="flex rounded-full bg-muted/70 p-0.5 text-[11px]">
              <button
                type="button"
                className={mode === "fast" ? "rounded-full bg-background px-2 py-0.5" : "px-2 py-0.5 text-muted-foreground"}
                disabled={sending}
                onClick={() => onModeChange("fast")}
              >
                {tr("wikiAsk.modeFast")}
              </button>
              <button
                type="button"
                className={mode === "deep" ? "rounded-full bg-background px-2 py-0.5" : "px-2 py-0.5 text-muted-foreground"}
                disabled={sending}
                onClick={() => onModeChange("deep")}
              >
                {tr("wikiAsk.modeDeep")}
              </button>
            </div>
          ) : null}
          </div>
          {sending ? (
            <Button type="button" size="icon-sm" variant="secondary" className="rounded-full focus-visible:ring-0" aria-label={tr("wikiAsk.stop")} onClick={onStop}>
              <Square size={13} />
            </Button>
          ) : (
            <Button type="submit" size="icon-sm" className="rounded-full focus-visible:ring-0" disabled={!canSend} aria-label={tr("wikiAsk.send")}>
              <Send size={15} />
            </Button>
          )}
        </div>
      </div>
      {showHint ? <p className="text-muted-foreground mt-1.5 px-1 text-[11px]">{tr("wikiAsk.hint")}</p> : null}
    </form>
  );
}

import { useEffect, useRef, useState } from "react";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { createPortal } from "react-dom";
import { Paperclip, Pencil, Send, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { BubbleAttachments, PendingAttachments } from "@/components/agents/chat/ChatAttachments";
import { imagePreviewOpen } from "@/components/editor/block-editor/tools/image/dom";
import { AI_FILE_ACCEPT, parseCommentFiles, persistCommentAttachments, revokeChatPreview, type LocalAttachment } from "@/lib/ai/chat";
import { cn } from "@/lib/utils";
import { COMMENT_MARK, backfillCommentTimes, commentQuote, commentRecords, notifyCommentChange, type CommentRecord } from "./commentMark";
import { closeCommentSidebar, commentTarget, commitComment, openCommentSidebar, removeCommentItem, subscribeCommentSidebar, type CommentTarget } from "./commentPanel";

type Frame = {
  top: number;
  height: number;
  right: number;
};

function overlayHost(holder: HTMLElement): HTMLElement {
  const shell = holder.closest("div.fixed.inset-x-0");
  return shell instanceof HTMLElement ? shell : document.body;
}

function publishedAgo(createdAt: number, now: number): { count?: number; kind: "justNow" | "minutes" | "hours" | "days" | "months" | "years" } | null {
  if (!createdAt) {
    return null;
  }
  const elapsed = Math.max(0, now - createdAt);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (elapsed < minute) {
    return { kind: "justNow" };
  }
  if (elapsed < hour) {
    return { kind: "minutes", count: Math.floor(elapsed / minute) };
  }
  if (elapsed < day) {
    return { kind: "hours", count: Math.floor(elapsed / hour) };
  }
  const days = Math.floor(elapsed / day);
  if (days < 30) {
    return { kind: "days", count: days };
  }
  if (days < 365) {
    return { kind: "months", count: Math.floor(days / 30) };
  }
  return { kind: "years", count: Math.floor(days / 365) };
}

export function CommentSidebar({ holder, readOnly }: { holder: HTMLElement | null; readOnly: boolean }) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [target, setTarget] = useState<CommentTarget | null>(commentTarget);
  const [records, setRecords] = useState<CommentRecord[]>([]);
  const [note, setNote] = useState("");
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTarget(commentTarget());
    return subscribeCommentSidebar(setTarget);
  }, []);

  useEffect(() => {
    setNote("");
    setAttachments([]);
    setError("");
    setEditingId(null);
  }, [target]);

  useEffect(() => {
    if (!holder) {
      return;
    }
    holder.querySelectorAll(`mark.${COMMENT_MARK}.is-active`).forEach((node) => node.classList.remove("is-active"));
    target?.mark?.classList.add("is-active");
    return () => target?.mark?.classList.remove("is-active");
  }, [holder, target]);

  useEffect(() => {
    if (!holder || !target) {
      setFrame(null);
      return;
    }
    const scroller = holder.closest(".ws-scrollbar") ?? holder;
    const place = () => {
      const rect = scroller.getBoundingClientRect();
      const next = {
        top: Math.round(rect.top + 12),
        height: Math.max(180, Math.round(rect.height - 24)),
        right: Math.max(12, Math.round(window.innerWidth - rect.right + 12)),
      };
      setFrame((current) =>
        current && current.top === next.top && current.height === next.height && current.right === next.right ? current : next,
      );
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(scroller);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [holder, target]);

  useEffect(() => {
    if (!holder || !target) {
      setRecords([]);
      return;
    }
    const read = () => {
      if (target.mark && !target.mark.isConnected) {
        closeCommentSidebar();
        return;
      }
      if (target.mark && backfillCommentTimes(target.mark)) {
        notifyCommentChange(target.mark);
      }
      setRecords(target.mark ? commentRecords(target.mark) : []);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(holder, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-comments", "data-comment", "data-comment-id"],
    });
    return () => observer.disconnect();
  }, [holder, target]);

  useEffect(() => {
    if (!target) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [target]);

  useEffect(() => {
    if (!target) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (imagePreviewOpen()) {
          return;
        }
        closeCommentSidebar();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target]);

  if (!holder || !target) {
    return null;
  }
  const locked = readOnly || target.readOnly;
  const box = frame ?? { top: 12, right: 12, height: 480 };

  const save = () => {
    if (!note.trim() && attachments.length === 0) {
      return;
    }
    void persistCommentAttachments(attachments)
      .then((files) => {
        const kept = commitComment(target, note, editingId, files);
        if (!kept) {
          closeCommentSidebar();
          return;
        }
        setAttachments([]);
        setNote("");
        setEditingId(null);
        openCommentSidebar({
          quote: commentQuote(kept.textContent ?? "") || target.quote,
          readOnly: target.readOnly,
          mark: kept,
          range: null,
        });
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : t("spotlight.attachmentFailed"));
      });
  };

  const removeItem = (id: string) => {
    if (!target.mark) {
      return;
    }
    const kept = removeCommentItem(target.mark, id);
    if (editingId === id) {
      setEditingId(null);
      setNote("");
      setAttachments([]);
    }
    if (!kept) {
      closeCommentSidebar();
      return;
    }
    openCommentSidebar({
      quote: commentQuote(kept.textContent ?? "") || target.quote,
      readOnly: target.readOnly,
      mark: kept,
      range: null,
    });
  };

  const editItem = (record: CommentRecord) => {
    setEditingId(record.id);
    setNote(record.text);
    setAttachments(record.attachments ?? []);
    setError("");
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) {
      return;
    }
    setError("");
    setUploading(true);
    try {
      const next = await parseCommentFiles(files);
      setAttachments((prev) => [...prev, ...next]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("spotlight.attachmentFailed"));
    } finally {
      setUploading(false);
      if (fileRef.current) {
        fileRef.current.value = "";
      }
    }
  };

  const canSend = Boolean(note.trim() || attachments.length) && !uploading;
  const formatCommentAge = (createdAt: number) => {
    const ago = publishedAgo(createdAt, now);
    if (!ago) {
      return "";
    }
    if (ago.kind === "justNow") {
      return t("comment.justNow");
    }
    const count = ago.count ?? 1;
    if (ago.kind === "minutes") {
      return t("comment.minutesAgo", { count });
    }
    if (ago.kind === "hours") {
      return t("comment.hoursAgo", { count });
    }
    if (ago.kind === "days") {
      return t("comment.daysAgo", { count });
    }
    if (ago.kind === "months") {
      return t("comment.monthsAgo", { count });
    }
    return t("comment.yearsAgo", { count });
  };

  return createPortal(
    <aside
      className={cn(
        "comment-sidebar fixed flex flex-col overflow-hidden border border-border/80 bg-background/95 backdrop-blur-md",
        isMobile
          ? "inset-x-0 bottom-0 top-auto z-50 h-[min(72vh,32rem)] w-full rounded-t-2xl shadow-[0_-12px_40px_rgb(0_0_0/0.16)]"
          : "z-30 rounded-2xl shadow-[-16px_12px_48px_rgb(0_0_0/0.14)]",
      )}
      style={isMobile ? undefined : { top: box.top, right: box.right, height: box.height }}
      aria-label={t("comment.title")}
    >
      {isMobile ? <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-border" /> : null}
      <header className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3.5 pb-2">
        <p className="text-sm font-semibold tracking-tight">{t("comment.title")}</p>
        <Button type="button" variant="ghost" size="icon" aria-label={t("comment.close")} onClick={() => closeCommentSidebar()}>
          <X size={16} />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3 pb-3">
        {records.length === 0 ? <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t("comment.empty")}</p> : null}
        {records.map((record) => (
          <article key={record.id} className="group">
            <div
              className={cn(
                "relative w-full rounded-2xl rounded-tl-md px-3 py-2 text-sm leading-6",
                "bg-[color-mix(in_oklab,var(--foreground)_14%,transparent)]",
                editingId === record.id && "ring-1 ring-foreground/25",
              )}
            >
              {record.createdAt ? (
                <time className="mb-0.5 block pr-14 text-xs leading-4 text-muted-foreground">{formatCommentAge(record.createdAt)}</time>
              ) : null}
              <div className="min-w-0">
                {record.text ? <p className="whitespace-pre-wrap">{record.text}</p> : null}
                {record.attachments?.length ? <BubbleAttachments items={record.attachments} /> : null}
              </div>
              {locked ? null : (
                <div
                  className={cn(
                    "absolute top-1.5 right-1.5 flex rounded-lg bg-background/85 opacity-0 shadow-sm transition-opacity",
                    "pointer-events-none group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100",
                    editingId === record.id && "pointer-events-auto opacity-100",
                  )}
                >
                  <button
                    type="button"
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={t("comment.edit")}
                    onClick={() => editItem(record)}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"
                    aria-label={t("comment.removeOne")}
                    onClick={() => removeItem(record.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      {locked ? null : (
        <form
          className="shrink-0 px-3 pt-1 pb-3"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          {editingId ? (
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>{t("comment.editing")}</span>
              <button
                type="button"
                className="hover:text-foreground"
                onClick={() => {
                  setEditingId(null);
                  setNote("");
                  setAttachments([]);
                }}
              >
                {t("common.cancel")}
              </button>
            </div>
          ) : null}
          {error ? <p className="text-destructive mb-2 text-xs">{error}</p> : null}
          <div className="rounded-2xl border border-border/40 bg-muted/20 px-2.5 pt-2.5 pb-2 focus-within:border-border/70">
            {attachments.length ? (
              <PendingAttachments
                items={attachments}
                onRemove={(id) =>
                  setAttachments((prev) => {
                    const drop = prev.find((item) => item.id === id);
                    if (drop) {
                      revokeChatPreview(drop);
                    }
                    return prev.filter((item) => item.id !== id);
                  })
                }
                className="pb-2"
              />
            ) : null}
            <textarea
              rows={2}
              value={note}
              maxLength={500}
              placeholder={t("comment.placeholder")}
              aria-label={t("comment.placeholder")}
              className="max-h-36 w-full resize-none bg-transparent px-2 py-1.5 text-sm outline-none"
              onChange={(event) => setNote(event.target.value)}
              onPaste={(event) => {
                const files = Array.from(event.clipboardData.files);
                if (files.length) {
                  event.preventDefault();
                  void addFiles(files);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  save();
                }
              }}
            />
            <div className="flex items-center justify-between gap-2 px-1">
              <input
                ref={fileRef}
                type="file"
                multiple
                accept={AI_FILE_ACCEPT}
                className="hidden"
                onChange={(event) => void addFiles(Array.from(event.target.files ?? []))}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                disabled={uploading}
                aria-label={t("comment.attach")}
                onClick={() => fileRef.current?.click()}
              >
                <Paperclip size={16} />
              </Button>
              <Button type="submit" size="icon-sm" className="rounded-full" disabled={!canSend} aria-label={editingId ? t("comment.save") : t("comment.publish")}>
                <Send size={15} />
              </Button>
            </div>
          </div>
        </form>
      )}
    </aside>,
    overlayHost(holder),
  );
}

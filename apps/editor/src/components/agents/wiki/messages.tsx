import { useMemo, type ReactNode } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ChatMarkdown } from "@/components/agents/chat/ChatMarkdown";
import { PendingAttachments } from "@/components/shared/attachments";
import { SoftScrollbar } from "@/components/shared/soft-scrollbar";
import { type ChatBubble } from "@/lib/ai/chat";
import { ChatProcess, hasProcess } from "./process";
import { renderCitedMarkdown, withCiteMarks } from "@/lib/ai/citeMarks";
import { sourceTypeKey, type WikiSource } from "@/lib/ai/sources";
import { locateFromSource, parseLocate, type LocateTarget } from "@/lib/locate/target";

function AssistantText({
  content,
  sources,
  onLocate,
  streaming,
}: {
  content: string;
  sources?: WikiSource[];
  onLocate: (target: LocateTarget | null) => void;
  streaming?: boolean;
}) {
  const { t: tr } = useTranslation();
  const marked = Boolean(sources?.length);
  const html = useMemo(
    () =>
      marked && sources
        ? renderCitedMarkdown(withCiteMarks(content, sources, tr("wikiAsk.citeFrom")), sources, (source) => tr(sourceTypeKey(source.sourceType)))
        : undefined,
    [content, marked, sources, tr],
  );
  return (
    <ChatMarkdown
      content={content}
      html={html}
      onCite={
        marked && sources
          ? (index) => {
              const source = sources[index];
              if (!source) {
                return;
              }
              void onLocate(parseLocate(source.locate) ?? locateFromSource(source));
            }
          : undefined
      }
      streaming={streaming}
    />
  );
}

function AssistantBubble({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-w-0 justify-start">
      <div className="bg-muted/70 min-w-0 max-w-[85%] overflow-hidden rounded-2xl rounded-bl-md px-3 py-2 text-sm break-words select-text">
        {children}
      </div>
    </div>
  );
}

export function ChatMessages({
  bubbles,
  sending,
  replyingId,
  copiedId,
  onCopy,
  onRegenerate,
  onLocate,
  titleOf,
}: {
  bubbles: ChatBubble[];
  sending: boolean;
  replyingId: string | null;
  copiedId: string | null;
  onCopy: (item: ChatBubble) => void;
  onRegenerate: (id: string) => void;
  onLocate: (target: LocateTarget | null) => void;
  titleOf?: (id: string) => string | undefined;
}) {
  const { t: tr } = useTranslation();
  const actions = (item: ChatBubble) =>
    item.id !== replyingId ? (
      <div className="-ml-1 mt-1 flex items-center gap-0.5">
        {item.content.trim() ? (
          <Button type="button" variant="ghost" size="icon-xs" aria-label={copiedId === item.id ? tr("wikiAsk.copied") : tr("wikiAsk.copy")} onClick={() => onCopy(item)}>
            <Copy size={14} />
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="icon-xs" disabled={sending} aria-label={tr("wikiAsk.regenerate")} onClick={() => onRegenerate(item.id)}>
          <RefreshCw size={14} />
        </Button>
      </div>
    ) : null;
  return (
    <SoftScrollbar className="min-h-0 min-w-0 flex-1" contentClassName="min-w-0 max-w-full space-y-3 px-3 py-4" stickToBottom jumpToBottomLabel={tr("common.scrollToBottom")}>
      {bubbles.length === 0 ? (
        <AssistantBubble>
          <p className="leading-5">{tr("wikiAsk.emptyHint")}</p>
        </AssistantBubble>
      ) : (
        bubbles.map((item) =>
          item.notice ? (
            <p
              key={item.id}
              className="text-muted-foreground mx-auto max-w-[90%] min-w-0 overflow-hidden rounded-xl bg-muted/70 px-3 py-2 text-center font-mono text-[11px] break-words whitespace-pre-wrap [overflow-wrap:anywhere]"
            >
              {item.content}
            </p>
          ) : item.role === "assistant" ? (
            hasProcess(item, sending && item.id === replyingId) ? (
              <div key={item.id} className="flex min-w-0 flex-col gap-2">
                <ChatProcess bubble={item} live={sending && item.id === replyingId} titleOf={titleOf} onOpenPage={(pageId) => onLocate({ type: "page", pageId, mode: "push" })} />
                {item.content.trim() ? (
                  <AssistantBubble>
                    <AssistantText content={item.content} sources={item.sources} onLocate={onLocate} streaming={sending && item.id === replyingId} />
                    {actions(item)}
                  </AssistantBubble>
                ) : (
                  actions(item)
                )}
              </div>
            ) : (
              <AssistantBubble key={item.id}>
                <AssistantText
                  content={item.content || (sending && item.id === replyingId ? tr("spotlight.thinking") : "")}
                  sources={item.sources}
                  onLocate={onLocate}
                  streaming={sending && item.id === replyingId}
                />
                {item.content.trim() ? actions(item) : null}
              </AssistantBubble>
            )
          ) : (
            <div key={item.id} className="flex min-w-0 justify-end">
              <div className="bg-foreground/14 text-foreground min-w-0 max-w-[85%] overflow-hidden rounded-2xl rounded-br-md px-3 py-2 text-sm break-words">
                {item.content ? <p className="leading-5 break-words whitespace-pre-wrap [overflow-wrap:anywhere]">{item.content}</p> : null}
                {item.attachments?.length ? (
                  <div className={item.content ? "mt-2" : undefined}>
                    <PendingAttachments items={item.attachments} />
                  </div>
                ) : null}
              </div>
            </div>
          ),
        )
      )}
    </SoftScrollbar>
  );
}

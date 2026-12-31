import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, LoaderCircle, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ChatMarkdown } from "@/components/agents/chat/ChatMarkdown";
import { cn } from "@/lib/utils";
import type { ChatBubble } from "@/lib/ai/chat";
import {
  fallbackProcess,
  processSteps,
  reasoningPreview,
  splitDuration,
  stepDetailLabel,
  stepPageId,
  type ChatStep,
  type ProcessItem,
} from "@/lib/ai/chatProcess";
import { isWriteTool, toolMeta } from "./tools";
import "./wiki.css";

/** 工具调用前的一两句进展也会先当正文流出来，写得够长才算开始正式回答 */
const ANSWER_CHARS = 160;

export function bubbleProcess(bubble: ChatBubble): ProcessItem[] {
  return bubble.process?.items ?? fallbackProcess(bubble.reasoning, bubble.steps);
}

export function hasProcess(bubble: ChatBubble, live: boolean): boolean {
  return bubbleProcess(bubble).length > 0 || Boolean(bubble.deep && (live || bubble.process?.stopped));
}

function Row({ icon, rail, children }: { icon: ReactNode; rail: boolean; children: ReactNode }) {
  return (
    <li className="relative flex min-w-0 gap-2 pb-2 last:pb-0">
      {rail ? <span aria-hidden className="absolute top-5 bottom-0.5 left-[7.5px] w-px bg-border" /> : null}
      <span className="flex h-5 w-4 shrink-0 items-center justify-center text-muted-foreground">{icon}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

/** 回看时思考内容不太长就直接摊开，省得再点一次 */
const OPEN_THOUGHT_CHARS = 1200;

function Thought({ text, active, collapsible, initialOpen }: { text: string; active: boolean; collapsible: boolean; initialOpen: boolean }) {
  const { t: tr } = useTranslation();
  const [open, setOpen] = useState(initialOpen);
  const [fade, setFade] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !active) {
      return;
    }
    if (follow.current) {
      el.scrollTop = el.scrollHeight;
    }
    setFade(el.scrollHeight > el.clientHeight + 4 && follow.current);
  }, [text, active]);

  if (active) {
    return (
      <div
        ref={box}
        className="wiki-thought-live"
        data-fade={fade}
        onScroll={(event) => {
          const el = event.currentTarget;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        <ChatMarkdown content={text} compact streaming className="wiki-thought" />
      </div>
    );
  }
  if (!collapsible) {
    return <ChatMarkdown content={text} compact className="wiki-thought" />;
  }
  return (
    <>
      <button
        type="button"
        className="flex h-5 w-full min-w-0 items-center gap-1.5 text-left text-[12.5px] text-muted-foreground hover:text-foreground"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="shrink-0">{tr("wikiAsk.thought")}</span>
        {open ? null : <span className="min-w-0 truncate opacity-70">{reasoningPreview(text)}</span>}
        <ChevronRight size={12} className={cn("shrink-0 transition-transform", open && "rotate-90")} />
      </button>
      {open ? <ChatMarkdown content={text} compact className="wiki-thought mt-1" /> : null}
    </>
  );
}

function StepLine({ step, titleOf, onOpenPage }: { step: ChatStep; titleOf?: (id: string) => string | undefined; onOpenPage?: (id: string) => void }) {
  const { t: tr } = useTranslation();
  const meta = toolMeta(step.tool);
  const detail = stepDetailLabel(step, titleOf) || (meta.label === "wikiAsk.toolOther" ? step.tool : "");
  const pageId = step.status === "done" ? stepPageId(step) : undefined;
  const busy = step.status === "running";
  const state =
    step.status === "error"
      ? tr("wikiAsk.stepError")
      : step.status === "denied"
        ? tr("wikiAsk.stepDenied")
        : step.status === "stopped"
          ? tr("wikiAsk.stepStopped")
          : step.status === "waiting"
            ? tr("wikiAsk.stepWaiting")
            : "";
  return (
    <>
      <div className="flex min-h-5 min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">
        <span className={cn("shrink-0", busy && "wiki-shimmer")}>{tr(meta.label)}</span>
        {detail ? (
          pageId && onOpenPage ? (
            <button type="button" className="min-w-0 truncate text-left text-foreground/80 underline-offset-2 hover:underline" title={detail} onClick={() => onOpenPage(pageId)}>
              {detail}
            </button>
          ) : (
            <span className="min-w-0 truncate text-foreground/70" title={detail}>
              {detail}
            </span>
          )
        ) : null}
        {state ? <span className={cn("shrink-0 text-xs", step.status === "error" && "text-destructive")}>{state}</span> : null}
      </div>
      {step.status === "error" && step.detail ? <p className="mt-0.5 text-xs break-words text-muted-foreground/80">{step.detail}</p> : null}
    </>
  );
}

export function ChatProcess({
  bubble,
  live,
  titleOf,
  onOpenPage,
}: {
  bubble: ChatBubble;
  live: boolean;
  titleOf?: (id: string) => string | undefined;
  onOpenPage?: (id: string) => void;
}) {
  const { t: tr } = useTranslation();
  /** null 表示跟随进度自动开合；用户点过以后听用户的 */
  const [manual, setManual] = useState<boolean | null>(null);
  const items = useMemo(() => bubbleProcess(bubble), [bubble]);
  if (!hasProcess(bubble, live)) {
    return null;
  }
  const steps = processSteps(items);
  const active = [...steps].reverse().find((step) => step.status === "running" || step.status === "waiting");
  const answering = live && !active && bubble.content.trim().length >= ANSWER_CHARS;
  const thinking = live && !answering;
  const expanded = items.length > 0 && (manual ?? thinking);

  const duration = () => {
    const ms = bubble.process?.durationMs;
    if (!ms) {
      return "";
    }
    const { minutes, seconds } = splitDuration(ms);
    return minutes ? tr("wikiAsk.durationMin", { minutes, seconds }) : tr("wikiAsk.durationSec", { seconds });
  };

  const thoughtChars = items.reduce((sum, item) => sum + (item.kind === "reasoning" ? item.text.length : 0), 0);
  const toolsOnly = !bubble.deep && !thoughtChars;

  let title: string;
  if (thinking) {
    title = active
      ? tr(active.status === "waiting" ? "wikiAsk.liveWaiting" : toolMeta(active.tool).live)
      : tr(toolsOnly ? "wikiAsk.toolsLive" : "wikiAsk.processLive");
  } else if (bubble.process?.stopped) {
    title = tr("wikiAsk.processStopped");
  } else {
    const took = live ? "" : duration();
    title = took
      ? tr(toolsOnly ? "wikiAsk.toolsDoneIn" : "wikiAsk.processDoneIn", { duration: took })
      : tr(toolsOnly ? "wikiAsk.toolsDone" : "wikiAsk.processDone");
  }
  // 收起后仍留着写过的文章，方便直接打开
  const written = expanded || live ? [] : steps.filter((step) => step.status === "done" && step.pageId && isWriteTool(step.tool));
  const stepRow = (step: ChatStep, rail: boolean) => {
    const Icon = toolMeta(step.tool).icon;
    return (
      <Row key={step.id} rail={rail} icon={step.status === "running" ? <LoaderCircle size={13} className="animate-spin" /> : <Icon size={13} />}>
        <StepLine step={step} titleOf={titleOf} onOpenPage={onOpenPage} />
      </Row>
    );
  };
  const summary = !thinking && steps.length ? tr("wikiAsk.processSteps", { count: steps.length }) : "";
  const collapsible = items.length > 1 || (Boolean(bubble.process?.stopped) && thoughtChars > OPEN_THOUGHT_CHARS);

  return (
    <div className="min-w-0 select-text">
      <button
        type="button"
        className="-ml-1 flex max-w-full items-center gap-1.5 rounded-md px-1 py-0.5 text-left text-[13px] text-muted-foreground transition-colors enabled:hover:text-foreground disabled:cursor-default"
        disabled={!items.length}
        aria-expanded={items.length ? expanded : undefined}
        onClick={() => setManual(!expanded)}
      >
        <Sparkles size={14} className={cn("shrink-0", thinking && "motion-safe:animate-pulse")} />
        <span className={cn("truncate", thinking && "wiki-shimmer")} aria-live="polite">
          {title}
        </span>
        {summary ? <span className="shrink-0 text-xs opacity-70">· {summary}</span> : null}
        {items.length ? <ChevronRight size={14} className={cn("shrink-0 transition-transform duration-200", expanded && "rotate-90")} /> : null}
      </button>
      {expanded ? (
        <ol className="mt-2 min-w-0">
          {items.map((item, index) => {
            const last = index === items.length - 1;
            if (item.kind === "step") {
              return stepRow(item.step, !last);
            }
            return (
              <Row key={index} rail={!last} icon={<span className={cn("size-1.5 rounded-full", item.kind === "note" ? "bg-foreground/50" : "bg-muted-foreground/50")} />}>
                {item.kind === "note" ? (
                  <ChatMarkdown content={item.text} />
                ) : (
                  <Thought
                    text={item.text}
                    active={thinking && last && !bubble.content.trim()}
                    collapsible={collapsible}
                    initialOpen={!live && thoughtChars <= OPEN_THOUGHT_CHARS}
                  />
                )}
              </Row>
            );
          })}
        </ol>
      ) : written.length ? (
        <ol className="mt-1.5 min-w-0">{written.map((step) => stepRow(step, false))}</ol>
      ) : null}
    </div>
  );
}

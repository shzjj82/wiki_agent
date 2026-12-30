import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { ChatBubble } from "@/lib/ai/chat";

const TOOL_KEYS = {
  search_articles: "wikiAsk.toolSearch",
  list_articles: "wikiAsk.toolList",
  read_article: "wikiAsk.toolRead",
} as const;

function toolLabel(tool: string): "wikiAsk.toolSearch" | "wikiAsk.toolList" | "wikiAsk.toolRead" | "wikiAsk.toolOther" {
  if (tool === "search_articles" || tool === "list_articles" || tool === "read_article") {
    return TOOL_KEYS[tool];
  }
  return "wikiAsk.toolOther";
}

export function ChatProcess({
  bubble,
  live,
}: {
  bubble: ChatBubble;
  live: boolean;
}) {
  const { t: tr } = useTranslation();
  const [open, setOpen] = useState(live);
  const steps = bubble.steps ?? [];
  const progress = bubble.progress ?? [];
  const reasoning = bubble.reasoning?.trim() ?? "";
  if (!reasoning && !steps.length && !progress.length) {
    return null;
  }
  const expanded = live || open;
  return (
    <div className="mb-2 rounded-xl border border-border/40 bg-background/60">
      <button
        type="button"
        className="flex w-full items-center gap-1 px-2 py-1.5 text-left text-[11px] text-muted-foreground"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={expanded}
      >
        <ChevronDown size={12} className={cn("shrink-0 transition-transform", expanded ? "rotate-0" : "-rotate-90")} />
        <span>{live ? tr("wikiAsk.processLive") : tr("wikiAsk.processDone", { count: steps.length })}</span>
      </button>
      {expanded ? (
        <div className="space-y-1.5 border-t border-border/30 px-2 py-1.5 text-[11px] leading-4 text-muted-foreground">
          {reasoning ? <p className="whitespace-pre-wrap break-words">{reasoning}</p> : null}
          {progress.map((line, index) => (
            <p key={`${index}-${line.slice(0, 12)}`} className="whitespace-pre-wrap break-words">
              {line}
            </p>
          ))}
          {steps.map((step) => (
            <p key={step.id} className="break-words">
              {tr(toolLabel(step.tool))}
              {step.label ? ` · ${step.label}` : ""}
              {" · "}
              {step.status === "running" ? tr("wikiAsk.stepRunning") : step.status === "error" ? tr("wikiAsk.stepError") : tr("wikiAsk.stepDone")}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

import { Brain, Check, ChevronDown, Sparkles, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import type { AiChatMode, AiReasoningEffort } from "@/lib/ai/client";
import { cn } from "@/lib/utils";
import { ComposerMenu } from "./composerMenu";

const OPTIONS = [
  {
    key: "fast",
    mode: "fast" as AiChatMode,
    effort: undefined as AiReasoningEffort | undefined,
    icon: Zap,
    label: "wikiAsk.modeFast",
    shortLabel: "wikiAsk.modeFast",
    hint: "wikiAsk.modeFastHint",
  },
  {
    key: "deep:low",
    mode: "deep" as AiChatMode,
    effort: "low" as AiReasoningEffort | undefined,
    icon: Sparkles,
    label: "wikiAsk.modeDeepLow",
    shortLabel: "wikiAsk.modeDeepLow",
    hint: "wikiAsk.modeDeepLowHint",
  },
  {
    key: "deep:high",
    mode: "deep" as AiChatMode,
    effort: "high" as AiReasoningEffort | undefined,
    icon: Sparkles,
    label: "wikiAsk.modeDeepHigh",
    shortLabel: "wikiAsk.modeDeepHigh",
    hint: "wikiAsk.modeDeepHighHint",
  },
  {
    key: "deep:max",
    mode: "deep" as AiChatMode,
    effort: "max" as AiReasoningEffort | undefined,
    icon: Brain,
    label: "wikiAsk.modeDeepMax",
    shortLabel: "wikiAsk.modeDeepMax",
    hint: "wikiAsk.modeDeepMaxHint",
  },
] as const;

export function ModePicker({
  mode,
  reasoningEffort,
  mobile,
  disabled,
  onChange,
  onClosed,
}: {
  mode: AiChatMode;
  reasoningEffort: AiReasoningEffort;
  mobile: boolean;
  disabled: boolean;
  onChange: (mode: AiChatMode, effort?: AiReasoningEffort) => void;
  onClosed?: () => void;
}) {
  const { t: tr } = useTranslation();
  const activeKey = mode === "fast" ? "fast" : `deep:${reasoningEffort}`;
  const current = OPTIONS.find((item) => item.key === activeKey) ?? OPTIONS[2];
  const CurrentIcon = current.icon;
  return (
    <ComposerMenu
      mobile={mobile}
      title={tr("wikiAsk.modeTitle")}
      onClosed={onClosed}
      trigger={({ open, onClick }) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-label={`${tr("wikiAsk.modeTitle")}: ${tr(current.label)}`}
          {...(mobile ? { "aria-haspopup": "dialog" as const, "aria-expanded": open, onClick } : {})}
          className="h-8 min-w-0 shrink gap-1 rounded-full px-2.5 text-xs font-normal text-muted-foreground"
        >
          <CurrentIcon />
          <span className="truncate">{tr(current.shortLabel)}</span>
          <ChevronDown className={cn("size-3 transition-transform", open && "rotate-180")} />
        </Button>
      )}
    >
      {(close) =>
        OPTIONS.map((item) => {
          const Icon = item.icon;
          const selected = item.key === activeKey;
          const body = (
            <>
              <Icon size={mobile ? 18 : 16} className="mt-0.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className={cn("block font-medium", mobile ? "text-[15px]" : "text-[13px]")}>{tr(item.label)}</span>
                <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">{tr(item.hint)}</span>
              </span>
              <Check size={16} className={cn("shrink-0 self-center", !selected && "invisible")} />
            </>
          );
          return mobile ? (
            <button
              key={item.key}
              type="button"
              aria-pressed={selected}
              className={cn("flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left active:bg-muted", selected && "bg-muted/60")}
              onClick={() => {
                onChange(item.mode, item.effort);
                close();
              }}
            >
              {body}
            </button>
          ) : (
            <DropdownMenuItem
              key={item.key}
              role="menuitemradio"
              aria-checked={selected}
              aria-label={tr(item.label)}
              className="h-auto cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2"
              onSelect={() => {
                onChange(item.mode, item.effort);
                close();
              }}
            >
              {body}
            </DropdownMenuItem>
          );
        })
      }
    </ComposerMenu>
  );
}

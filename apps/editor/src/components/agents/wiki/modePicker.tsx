import { useState } from "react";
import { Check, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import type { AiChatMode, AiReasoningEffort } from "@/lib/ai/client";
import { cn } from "@/lib/utils";
import { ComposerMenu } from "./composerMenu";

const MODES = [
  {
    value: "fast" as AiChatMode,
    label: "wikiAsk.modeFast",
    hint: "wikiAsk.modeFastHint",
  },
  {
    value: "deep" as AiChatMode,
    label: "wikiAsk.modeDeep",
    hint: "wikiAsk.modeDeepHint",
  },
] as const;

const EFFORTS = [
  {
    value: "low" as AiReasoningEffort,
    label: "Low",
    hint: "wikiAsk.modeDeepLowHint",
  },
  {
    value: "high" as AiReasoningEffort,
    label: "High",
    hint: "wikiAsk.modeDeepHighHint",
  },
  {
    value: "max" as AiReasoningEffort,
    label: "Max",
    hint: "wikiAsk.modeDeepMaxHint",
  },
] as const;

const EFFORT_LABELS: Record<AiReasoningEffort, string> = {
  low: "Low",
  high: "High",
  max: "Max",
};

export function ModePicker({
  model,
  mode,
  reasoningEffort,
  mobile,
  disabled,
  onChange,
  onClosed,
}: {
  model?: string | null;
  mode: AiChatMode;
  reasoningEffort: AiReasoningEffort;
  mobile: boolean;
  disabled: boolean;
  onChange: (mode: AiChatMode, effort?: AiReasoningEffort) => void;
  onClosed?: () => void;
}) {
  const { t: tr } = useTranslation();
  const [mobilePanel, setMobilePanel] = useState<"root" | "mode" | "effort">("root");
  const modelName = model?.trim() || "";
  const modeText = tr(mode === "deep" ? "wikiAsk.modeDeep" : "wikiAsk.modeFast");
  const effortText = EFFORT_LABELS[reasoningEffort];
  const triggerPrimary = modelName || modeText;
  const triggerSecondary = modelName ? (mode === "deep" ? effortText : modeText) : mode === "deep" ? effortText : "";
  const ariaSummary = [modelName, modeText, mode === "deep" ? effortText : ""].filter(Boolean).join(" ");

  return (
    <ComposerMenu
      mobile={mobile}
      align="end"
      contentClassName="w-64"
      title={
        mobilePanel === "mode"
          ? tr("wikiAsk.modeLabel")
          : mobilePanel === "effort"
            ? tr("wikiAsk.reasoningLabel")
            : tr("wikiAsk.modeTitle")
      }
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setMobilePanel("root");
        }
      }}
      onClosed={onClosed}
      trigger={({ open, onClick }) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-label={`${tr("wikiAsk.modeTitle")}: ${ariaSummary}`}
          {...(mobile ? { "aria-haspopup": "dialog" as const, "aria-expanded": open, onClick } : {})}
          className="h-8 max-w-[220px] min-w-0 shrink gap-1.5 rounded-full px-2.5 text-xs font-normal hover:bg-muted/70 focus-visible:ring-0"
        >
          <span className="truncate font-medium text-foreground/85">{triggerPrimary}</span>
          {triggerSecondary ? <span className="shrink-0 text-muted-foreground">{triggerSecondary}</span> : null}
          <ChevronUp className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform duration-150", open && "rotate-180")} />
        </Button>
      )}
    >
      {(close) =>
        mobile ? (
          mobilePanel === "root" ? (
            <div className="flex flex-col gap-1">
              {modelName ? (
                <div className="flex h-11 w-full items-center justify-between gap-3 rounded-xl px-3 text-[15px]">
                  <span className="shrink-0 font-medium text-foreground">{tr("wikiAsk.modelLabel")}</span>
                  <span className="truncate text-muted-foreground">{modelName}</span>
                </div>
              ) : null}
              <button
                type="button"
                className="flex h-12 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-[15px] active:bg-muted"
                onClick={() => setMobilePanel("mode")}
              >
                <span className="font-medium text-foreground">{tr("wikiAsk.modeLabel")}</span>
                <span className="flex items-center gap-1 text-muted-foreground">
                  <span>{modeText}</span>
                  <ChevronRight className="size-4 opacity-60" />
                </span>
              </button>
              {mode === "deep" ? (
                <button
                  type="button"
                  className="flex h-12 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-[15px] active:bg-muted"
                  onClick={() => setMobilePanel("effort")}
                >
                  <span className="font-medium text-foreground">{tr("wikiAsk.reasoningLabel")}</span>
                  <span className="flex items-center gap-1 text-muted-foreground">
                    <span>{effortText}</span>
                    <ChevronRight className="size-4 opacity-60" />
                  </span>
                </button>
              ) : null}
            </div>
          ) : mobilePanel === "mode" ? (
            <div className="flex flex-col gap-1">
              <button
                type="button"
                className="mb-1 flex items-center gap-1 px-2 py-1 text-xs text-muted-foreground active:text-foreground"
                onClick={() => setMobilePanel("root")}
              >
                <ChevronLeft className="size-3.5" />
                <span>{tr("wikiAsk.modeBack")}</span>
              </button>
              {MODES.map((item) => {
                const selected = mode === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={selected}
                    className={cn("flex w-full items-start rounded-xl px-3 py-3 text-left active:bg-muted", selected && "bg-muted/60")}
                    onClick={() => {
                      onChange(item.value);
                      close();
                    }}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-[15px] font-medium">{tr(item.label)}</span>
                        <Check size={16} className={cn("shrink-0", !selected && "invisible")} />
                      </span>
                      <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">{tr(item.hint)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <button
                type="button"
                className="mb-1 flex items-center gap-1 px-2 py-1 text-xs text-muted-foreground active:text-foreground"
                onClick={() => setMobilePanel("root")}
              >
                <ChevronLeft className="size-3.5" />
                <span>{tr("wikiAsk.modeBack")}</span>
              </button>
              {EFFORTS.map((item) => {
                const selected = mode === "deep" && reasoningEffort === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={selected}
                    className={cn("flex w-full items-start rounded-xl px-3 py-3 text-left active:bg-muted", selected && "bg-muted/60")}
                    onClick={() => {
                      onChange("deep", item.value);
                      close();
                    }}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-[15px] font-medium">{item.label}</span>
                        <Check size={16} className={cn("shrink-0", !selected && "invisible")} />
                      </span>
                      <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">{tr(item.hint)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )
        ) : (
          <>
            {modelName ? (
              <div className="flex h-9 items-center justify-between gap-4 rounded-xl px-3 text-[13px] select-none">
                <span className="shrink-0 font-medium text-foreground">{tr("wikiAsk.modelLabel")}</span>
                <span className="truncate text-muted-foreground" title={modelName}>{modelName}</span>
              </div>
            ) : null}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="h-10 cursor-pointer justify-between gap-4 rounded-xl px-3 text-[13px]">
                <span className="font-medium text-foreground">{tr("wikiAsk.modeLabel")}</span>
                <span className="flex items-center gap-1 text-muted-foreground">
                  <span>{modeText}</span>
                  <ChevronRight className="size-3.5 opacity-60" />
                </span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent alignOffset={-6} collisionPadding={8} className="w-60" data-composer-menu="">
                {MODES.map((item) => {
                  const selected = mode === item.value;
                  return (
                    <DropdownMenuItem
                      key={item.value}
                      role="menuitemradio"
                      aria-checked={selected}
                      aria-label={tr(item.label)}
                      className="h-auto cursor-pointer items-start rounded-xl px-2.5 py-2"
                      onSelect={() => {
                        onChange(item.value);
                        close();
                      }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-medium">{tr(item.label)}</span>
                          <Check size={15} className={cn("shrink-0", !selected && "invisible")} />
                        </span>
                        <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">{tr(item.hint)}</span>
                      </span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {mode === "deep" ? (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="h-10 cursor-pointer justify-between gap-4 rounded-xl px-3 text-[13px]">
                  <span className="font-medium text-foreground">{tr("wikiAsk.reasoningLabel")}</span>
                  <span className="flex items-center gap-1 text-muted-foreground">
                    <span>{effortText}</span>
                    <ChevronRight className="size-3.5 opacity-60" />
                  </span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent alignOffset={-6} collisionPadding={8} className="w-60" data-composer-menu="">
                  {EFFORTS.map((item) => {
                    const selected = reasoningEffort === item.value;
                    return (
                      <DropdownMenuItem
                        key={item.value}
                        role="menuitemradio"
                        aria-checked={selected}
                        aria-label={item.label}
                        className="h-auto cursor-pointer items-start rounded-xl px-2.5 py-2"
                        onSelect={() => {
                          onChange("deep", item.value);
                          close();
                        }}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-medium">{item.label}</span>
                            <Check size={15} className={cn("shrink-0", !selected && "invisible")} />
                          </span>
                          <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">{tr(item.hint)}</span>
                        </span>
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ) : null}
          </>
        )
      }
    </ComposerMenu>
  );
}

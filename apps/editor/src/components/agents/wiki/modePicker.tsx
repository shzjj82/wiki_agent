import { Check, ChevronDown, Sparkles, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import type { AiChatMode } from "@/lib/ai/client";
import { cn } from "@/lib/utils";
import { ComposerMenu } from "./composerMenu";

const MODES = [
  { id: "fast", icon: Zap, label: "wikiAsk.modeFast", hint: "wikiAsk.modeFastHint" },
  { id: "deep", icon: Sparkles, label: "wikiAsk.modeDeep", hint: "wikiAsk.modeDeepHint" },
] as const;

export function ModePicker({
  mode,
  mobile,
  disabled,
  onChange,
  onClosed,
}: {
  mode: AiChatMode;
  mobile: boolean;
  disabled: boolean;
  onChange: (mode: AiChatMode) => void;
  onClosed?: () => void;
}) {
  const { t: tr } = useTranslation();
  const current = MODES.find((item) => item.id === mode) ?? MODES[0];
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
          <span className="truncate">{tr(current.label)}</span>
          <ChevronDown className={cn("size-3 transition-transform", open && "rotate-180")} />
        </Button>
      )}
    >
      {(close) =>
        MODES.map((item) => {
          const Icon = item.icon;
          const selected = item.id === mode;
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
              key={item.id}
              type="button"
              aria-pressed={selected}
              className={cn("flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left active:bg-muted", selected && "bg-muted/60")}
              onClick={() => {
                onChange(item.id);
                close();
              }}
            >
              {body}
            </button>
          ) : (
            <DropdownMenuItem
              key={item.id}
              role="menuitemradio"
              aria-checked={selected}
              aria-label={tr(item.label)}
              className="h-auto cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2"
              onSelect={() => {
                onChange(item.id);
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

import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { McpGuidePanel } from "./McpGuideView";

/** 从账号菜单、手机「更多」或 `/app/mcp` 打开。手机上铺满整屏，其余用弹出窗。 */
export function McpGuideDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(44rem,calc(100vh-4rem))] w-[min(48rem,calc(100%-3rem))] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none max-md:h-dvh max-md:w-full max-md:rounded-none max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)]">
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
          <DialogTitle className="text-sm font-medium">{t("mcpGuide.title")}</DialogTitle>
          <button
            type="button"
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={t("mcpGuide.close")}
            onClick={() => onOpenChange(false)}
          >
            <X size={16} />
          </button>
        </div>
        <DialogDescription className="sr-only">{t("mcpGuide.intro")}</DialogDescription>
        {open ? <McpGuidePanel /> : null}
      </DialogContent>
    </Dialog>
  );
}

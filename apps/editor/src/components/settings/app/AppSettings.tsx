import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { SettingsPanel } from "./panel";

/** 从用户菜单打开。手机上不放入口。网页和桌面客户端都用弹出窗。 */
export function AppSettings({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  if (isMobile) {
    return null;
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[min(40rem,calc(100vh-4rem))] w-[min(72rem,calc(100%-3rem))] max-w-none gap-0 overflow-hidden p-0 sm:max-w-none">
        <DialogTitle className="sr-only">{t("preferences.open")}</DialogTitle>
        <DialogDescription className="sr-only">{t("preferences.general")}</DialogDescription>
        <SettingsPanel onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

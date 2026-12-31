import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const LazySettingsPanel = lazy(() =>
  import("./panel").then((module) => ({ default: module.SettingsPanel })),
);

/** 从用户菜单、本地模式页脚或手机「更多」打开。手机上铺满整屏，其余用弹出窗。 */
export function AppSettings({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[min(40rem,calc(100vh-4rem))] w-[min(72rem,calc(100%-3rem))] max-w-none gap-0 overflow-hidden p-0 sm:max-w-none max-md:h-dvh max-md:w-full max-md:rounded-none max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)]">
        <DialogTitle className="sr-only">{t("preferences.open")}</DialogTitle>
        <DialogDescription className="sr-only">{t("preferences.general")}</DialogDescription>
        {open ? (
          <Suspense fallback={null}>
            <LazySettingsPanel onClose={() => onOpenChange(false)} />
          </Suspense>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

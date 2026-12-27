import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { collectHeadings, jumpToHeading } from "./headings";

/** 手机上的目录：从「更多」打开，列出标题，点一下收起并跳过去。 */
export function OutlineSheet({ root, onClose }: { root: HTMLElement | null; onClose: () => void }) {
  const { t } = useTranslation();
  const items = useMemo(() => (root ? collectHeadings(root) : []), [root]);
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="bottom" onCloseAutoFocus={(event) => event.preventDefault()}>
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted" />
        <SheetTitle className="px-4 py-3 text-left">{t("blockEditor.outline")}</SheetTitle>
        <SheetDescription className="sr-only">{t("blockEditor.outlineLabel")}</SheetDescription>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {items.length === 0 ? <p className="px-3 py-2 text-sm text-muted-foreground">{t("blockEditor.outlineEmpty")}</p> : null}
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn(
                "flex min-h-11 w-full items-center rounded-lg py-2 pr-3 text-left text-sm hover:bg-muted",
                item.level === 1 && "pl-3 font-medium",
                item.level === 2 && "pl-6",
                item.level === 3 && "pl-9",
                item.level === 4 && "pl-12",
              )}
              onClick={() => {
                onClose();
                if (root) jumpToHeading(root, item);
              }}
            >
              <span className="min-w-0 break-words">{item.text}</span>
            </button>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}

import { useRef, useState, type ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";

/** 输入栏上方的浮层开着时，Esc 只关浮层 */
export function composerMenuOpen(): boolean {
  return Boolean(document.querySelector('[data-composer-menu][data-state="open"]'));
}

/** 输入栏上的菜单：桌面是向上弹出的下拉层，手机是底部面板。 */
export function ComposerMenu({
  mobile,
  title,
  trigger,
  onClosed,
  children,
}: {
  mobile: boolean;
  title: string;
  trigger: (state: { open: boolean; onClick?: () => void }) => ReactNode;
  onClosed?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const restore = useRef(false);
  const close = () => {
    restore.current = true;
    setOpen(false);
  };
  const onCloseAutoFocus = (event: Event) => {
    if (mobile) {
      // 手机上把焦点还给按钮没有意义，也不主动弹键盘
      event.preventDefault();
    } else if (restore.current && onClosed) {
      event.preventDefault();
      onClosed();
    }
    restore.current = false;
  };

  if (mobile) {
    return (
      <>
        {trigger({
          open,
          onClick: () => {
            if (document.activeElement instanceof HTMLElement) {
              document.activeElement.blur();
            }
            setOpen(true);
          },
        })}
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="bottom" data-composer-menu="" onCloseAutoFocus={onCloseAutoFocus}>
            <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted" />
            <SheetTitle className="px-4 pt-3 pb-2 text-left">{title}</SheetTitle>
            <SheetDescription className="sr-only">{title}</SheetDescription>
            <div className="min-h-0 overflow-y-auto px-2 pb-2">{children(close)}</div>
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>{trigger({ open })}</DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="z-[60] w-64 rounded-xl p-1.5" data-composer-menu="" aria-label={title} onCloseAutoFocus={onCloseAutoFocus}>
        {children(close)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

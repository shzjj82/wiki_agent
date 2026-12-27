import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** `stacked`：控件较宽，窄屏上放到说明下面 */
export function SettingRow({ label, hint, stacked, children }: { label: string; hint: string; stacked?: boolean; children: ReactNode }) {
  return (
    <div className={cn("flex items-center justify-between gap-8 py-4 max-md:gap-4", stacked && "max-md:flex-col max-md:items-start")}>
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{hint}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

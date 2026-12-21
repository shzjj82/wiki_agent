import type { ReactNode } from "react";

export function SettingRow({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-8 py-4">
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{hint}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function LaterSection({ title, hint, later }: { title: string; hint: string; later: string }) {
  return (
    <div>
      <h2 className="mb-3 px-1 text-sm text-muted-foreground">{title}</h2>
      <div className="rounded-xl bg-background px-5 py-4 shadow-sm ring-1 ring-border/60">
        <div className="text-sm font-medium text-foreground">{title}</div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{hint}</p>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">{later}</p>
      </div>
    </div>
  );
}

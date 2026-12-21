type EmptyKind = "unread" | "read" | "todos";

export function EmptyIllustration({ kind }: { kind: EmptyKind }) {
  if (kind === "todos") {
    return (
      <svg width="120" height="88" viewBox="0 0 120 88" fill="none" aria-hidden="true">
        <ellipse cx="60" cy="78" rx="36" ry="5" fill="#f1f1ef" />
        <g stroke="#191919" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="28" y="14" width="64" height="54" rx="8" fill="#fff" />
          <circle cx="42" cy="30" r="5" fill="#fff" />
          <path d="M40 30h4M42 28v4" />
          <path d="M54 30h26" />
          <circle cx="42" cy="46" r="5" fill="#fff" />
          <path d="M39.5 46.5 41.2 48.2 45 44.4" />
          <path d="M54 46h22" />
          <path d="M54 60h16" opacity="0.45" />
        </g>
      </svg>
    );
  }
  if (kind === "read") {
    return (
      <svg width="120" height="88" viewBox="0 0 120 88" fill="none" aria-hidden="true">
        <ellipse cx="60" cy="78" rx="36" ry="5" fill="#f1f1ef" />
        <g stroke="#191919" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M30 28h60v36a6 6 0 0 1-6 6H36a6 6 0 0 1-6-6V28Z" fill="#fff" />
          <path d="M30 28 60 48l30-20" fill="#f7f7f5" />
          <path d="M44 58h20" opacity="0.45" />
          <circle cx="86" cy="58" r="10" fill="#fff" />
          <path d="m81.5 58.5 3 3 6.5-7" />
        </g>
      </svg>
    );
  }
  return (
    <svg width="120" height="88" viewBox="0 0 120 88" fill="none" aria-hidden="true">
      <ellipse cx="60" cy="78" rx="36" ry="5" fill="#f1f1ef" />
      <g stroke="#191919" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M30 28h60v36a6 6 0 0 1-6 6H36a6 6 0 0 1-6-6V28Z" fill="#fff" />
        <path d="M30 28 60 48l30-20" fill="#f7f7f5" />
        <path d="M44 58h32" opacity="0.45" />
      </g>
    </svg>
  );
}

export function Empty({ kind, label }: { kind: EmptyKind; label: string }) {
  return (
    <div className="flex h-[calc(4*4.5rem+3*0.375rem)] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border/70 bg-background/70 px-4 text-center">
      <EmptyIllustration kind={kind} />
      <p className="text-muted-foreground max-w-[12rem] text-xs leading-5">{label}</p>
    </div>
  );
}

export type { EmptyKind };

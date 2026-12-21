import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { NotifyNotice } from "@/store/notifyStore";
import { Empty, type EmptyKind } from "./empty";
import { formatWhen, noticeKindKey } from "./time";

export function NoticeList({
  notices,
  busyId,
  locale,
  emptyKind,
  empty,
  unread,
  onOpen,
}: {
  notices: NotifyNotice[];
  busyId: string | null;
  locale: string;
  emptyKind: EmptyKind;
  empty: string;
  unread: boolean;
  onOpen: (notice: NotifyNotice) => void;
}) {
  const { t } = useTranslation();
  if (notices.length === 0) {
    return <Empty kind={emptyKind} label={empty} />;
  }
  return (
    <>
      {notices.map((notice) => {
        const line = notice.title.trim() || notice.content.trim() || t("notify.untitled");
        const when = formatWhen(notice.createdAt, locale);
        const kindKey = noticeKindKey(notice);
        const kind = kindKey ? t(kindKey) : "";
        const reading = busyId === notice.id;
        return (
          <button
            key={notice.id}
            type="button"
            className={cn(
              "flex h-10 w-full items-center gap-2 border-b border-border/40 px-3 text-left transition-colors duration-150 last:border-b-0 motion-reduce:transition-none",
              reading ? "pointer-events-none opacity-40" : "hover:bg-muted/50",
              !unread && "opacity-80",
            )}
            disabled={reading}
            onClick={() => onOpen(notice)}
          >
            {unread ? <span className="size-1.5 shrink-0 rounded-full bg-red-500" /> : <span className="size-1.5 shrink-0" />}
            {kindKey === "notify.noticeOverdue" ? (
              <span className="shrink-0 rounded-full bg-[#fde8e4] px-1.5 py-0.5 text-[10px] leading-none text-[#c2410c]">
                {kind}
              </span>
            ) : kind ? (
              <span className="shrink-0 text-[11px] leading-none text-muted-foreground">{kind}</span>
            ) : null}
            <span className="min-w-0 flex-1 truncate text-[13px] leading-5 text-foreground">{line}</span>
            {when ? <span className="shrink-0 text-[11px] leading-none tabular-nums text-muted-foreground">{when}</span> : null}
          </button>
        );
      })}
    </>
  );
}

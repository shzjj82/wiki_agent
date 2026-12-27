import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { loadSession, subscribeSession, type RemoteSession } from "@/store/remoteStore";
import { formatBytes, loadUsage, loadUsageFiles, type UsageFile, type UsageFilePage, type UsagePeriod, type UsageSnapshot } from "@/store/usageStore";
import type { AttachmentData } from "@/store/fileStore";

const USAGE_PERIODS: UsagePeriod[] = ["month", "quarter", "year"];

const PERIOD_LABEL: Record<UsagePeriod, "preferences.usageMonth" | "preferences.usageQuarter" | "preferences.usageYear"> = {
  month: "preferences.usageMonth",
  quarter: "preferences.usageQuarter",
  year: "preferences.usageYear",
};

const LINE_TAB = "h-full flex-none rounded-none px-0.5 group-data-horizontal/tabs:after:bottom-0";

export function UsageSection({ onOpenFile }: { onOpenFile: (file: AttachmentData) => void }) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<UsagePeriod>("month");
  const [session, setSession] = useState<RemoteSession | null>(() => loadSession());
  const [tokens, setTokens] = useState<UsageSnapshot["tokens"] | null>(null);
  const [storage, setStorage] = useState<UsageSnapshot["storage"] | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "signedOut">("loading");
  const [tokenPhase, setTokenPhase] = useState<"loading" | "ready" | "error">("loading");
  const [detail, setDetail] = useState(false);
  useEffect(() => subscribeSession(setSession), []);
  useEffect(() => {
    if (!session?.token && !session?.refreshToken) {
      setTokens(null);
      setStorage(null);
      setPhase("signedOut");
      return;
    }
    let alive = true;
    setTokenPhase("loading");
    loadUsage(session, period)
      .then((next) => {
        if (!alive) return;
        setTokens(next.tokens);
        setStorage(next.storage);
        setTokenPhase("ready");
        setPhase("ready");
      })
      .catch(() => {
        if (!alive) return;
        setTokenPhase("error");
        setPhase((current) => (current === "ready" ? current : "error"));
      });
    return () => {
      alive = false;
    };
  }, [session, period]);
  const showBody = phase === "ready" && storage;
  if (showBody && detail && session) {
    return <StorageDetail session={session} period={period} count={storage.count} bytes={storage.bytes} onBack={() => setDetail(false)} onOpenFile={onOpenFile} />;
  }
  return (
    <div>
      <h2 className="mb-3 px-1 text-sm text-muted-foreground">{t("preferences.usage")}</h2>
      <p className="mb-4 px-1 text-xs leading-5 text-muted-foreground">{t("preferences.usageHint")}</p>
      {phase === "signedOut" ? <UsageNote text={t("preferences.usageSignedOut")} /> : null}
      {phase === "loading" ? <UsageNote text={t("preferences.usageLoading")} /> : null}
      {phase === "error" ? <UsageNote text={t("preferences.usageFailed")} /> : null}
      {showBody ? (
        <>
          <div className="rounded-xl bg-background px-5 py-4 shadow-sm ring-1 ring-border/60">
            <div className="text-sm font-medium">{t("preferences.usageTokens")}</div>
            <Tabs value={period} onValueChange={(value) => setPeriod(value as UsagePeriod)} className="mt-3 gap-0">
              <TabsList variant="line" className="h-9 w-full justify-start gap-5 border-b border-border p-0 group-data-horizontal/tabs:h-auto">
                {USAGE_PERIODS.map((item) => (
                  <TabsTrigger key={item} value={item} className={LINE_TAB}>
                    {t(PERIOD_LABEL[item])}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            {tokenPhase === "error" ? (
              <p className="mt-3 text-sm text-muted-foreground">{t("preferences.usageFailed")}</p>
            ) : tokens ? (
              <>
                <div className={cn("mt-3 grid grid-cols-3 gap-3", tokenPhase === "loading" ? "opacity-60" : undefined)}>
                  <UsageFigure label={t("preferences.usagePrompt")} value={tokens.prompt} />
                  <UsageFigure label={t("preferences.usageCompletion")} value={tokens.completion} />
                  <UsageFigure label={t("preferences.usageTotal")} value={tokens.total} />
                </div>
                {tokens.total === 0 ? <p className="mt-3 text-xs leading-5 text-muted-foreground">{t("preferences.usageEmptyTokens")}</p> : null}
              </>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">{t("preferences.usageLoading")}</p>
            )}
          </div>
          <div className="mt-4 rounded-xl bg-background px-5 py-4 shadow-sm ring-1 ring-border/60">
            <div className="flex items-baseline justify-between gap-4">
              <div className="text-sm font-medium">{t("preferences.usageStorage")}</div>
              <div className="text-sm text-muted-foreground">{formatBytes(storage.bytes)}</div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-4">
              <p className="text-xs leading-5 text-muted-foreground">
                {storage.count === 0 ? t("preferences.usageEmptyFiles") : t("preferences.usageFileCount", { count: storage.count })}
              </p>
              {storage.count > 0 ? (
                <button type="button" className="text-sm text-foreground hover:underline" onClick={() => setDetail(true)}>
                  {t("preferences.usageDetail")}
                </button>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function StorageDetail({
  session,
  period,
  count,
  bytes,
  onBack,
  onOpenFile,
}: {
  session: RemoteSession;
  period: UsagePeriod;
  count: number;
  bytes: number;
  onBack: () => void;
  onOpenFile: (file: AttachmentData) => void;
}) {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<UsageFilePage | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let alive = true;
    setPhase("loading");
    loadUsageFiles(session, period, page)
      .then((next) => {
        if (!alive) return;
        setData(next);
        setPhase("ready");
      })
      .catch(() => {
        if (alive) setPhase("error");
      });
    return () => {
      alive = false;
    };
  }, [session, period, page]);
  const pages = data?.pages ?? 1;
  return (
    <div>
      <button type="button" className="mb-3 px-1 text-sm text-muted-foreground hover:text-foreground" onClick={onBack}>
        {t("preferences.usageBack")}
      </button>
      <div className="rounded-xl bg-background px-5 py-4 shadow-sm ring-1 ring-border/60">
        <div className="flex items-baseline justify-between gap-4">
          <div className="text-sm font-medium">{t("preferences.usageStorage")}</div>
          <div className="text-sm text-muted-foreground">{formatBytes(bytes)}</div>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{t("preferences.usageFileCount", { count })}</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("preferences.usageFilesHint")}</p>
        {phase === "loading" && !data ? <p className="mt-3 text-sm text-muted-foreground">{t("preferences.usageLoading")}</p> : null}
        {phase === "error" && !data ? <p className="mt-3 text-sm text-muted-foreground">{t("preferences.usageFailed")}</p> : null}
        {data ? (
          <>
            {data.files.length === 0 ? (
              <p className="mt-3 text-xs leading-5 text-muted-foreground">{t("preferences.usageEmptyFiles")}</p>
            ) : (
              <ul className={cn("mt-3 divide-y divide-border/70", phase === "loading" ? "opacity-60" : undefined)}>
                {data.files.map((file) => (
                  <li key={file.key}>
                    <button type="button" className="flex w-full items-baseline justify-between gap-4 py-2 text-left hover:bg-muted/70" onClick={() => onOpenFile(usageAttachment(file))}>
                      <div className="min-w-0">
                        <div className="truncate text-sm">{file.name}</div>
                        <div className="text-xs text-muted-foreground">{formatUsageDate(file.createdAt, i18n.language)}</div>
                      </div>
                      <div className="shrink-0 text-xs text-muted-foreground">{formatBytes(file.size)}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {pages > 1 ? (
              <div className="mt-3 flex items-center justify-between gap-3 text-sm">
                <button type="button" className="text-muted-foreground enabled:hover:text-foreground disabled:opacity-40" disabled={page <= 1 || phase === "loading"} onClick={() => setPage((current) => Math.max(1, current - 1))}>
                  {t("preferences.usagePrev")}
                </button>
                <span className="text-xs text-muted-foreground">{t("preferences.usagePage", { page: data.page, pages })}</span>
                <button type="button" className="text-muted-foreground enabled:hover:text-foreground disabled:opacity-40" disabled={page >= pages || phase === "loading"} onClick={() => setPage((current) => current + 1)}>
                  {t("preferences.usageNext")}
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

function UsageFigure({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-medium tabular-nums">{value.toLocaleString()}</div>
    </div>
  );
}

function UsageNote({ text }: { text: string }) {
  return (
    <div className="rounded-xl bg-background px-5 py-4 text-sm text-muted-foreground shadow-sm ring-1 ring-border/60">{text}</div>
  );
}

function usageAttachment(file: UsageFile): AttachmentData {
  return {
    fileId: file.key,
    name: file.name,
    size: file.size,
    mime: file.contentType || "application/octet-stream",
    source: "remote",
    url: file.url || undefined,
  };
}

function formatUsageDate(value: string, language: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(language, { year: "numeric", month: "short", day: "numeric" });
}

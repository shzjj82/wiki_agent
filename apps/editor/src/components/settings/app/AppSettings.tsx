import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Database, Download, Gauge, Palette, Search, SlidersHorizontal, X, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { appLocale, setAppLocale, type AppLocale } from "@/i18n";
import { APP_LOCALES, LOCALE_NATIVE } from "@/i18n/resolveLocale";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { readWidePage, subscribeWidePage, writeWidePage } from "@/store/pageWidth";
import { readSpellcheck, subscribeSpellcheck, writeSpellcheck } from "@/store/spellcheck";
import { readSyncSettings, subscribeSyncSettings, writeSyncSettings } from "@/store/syncSettings";
import { loadSession, subscribeSession, type RemoteSession } from "@/store/remoteStore";
import { FileViewer } from "@/components/shared/file-viewer";
import { formatBytes, loadUsage, loadUsageFiles, type UsageFile, type UsageFilePage, type UsagePeriod, type UsageSnapshot } from "@/store/usageStore";
import type { AttachmentData } from "@/store/fileStore";

type SectionId = "general" | "usage" | "appearance" | "import" | "manage";
type PreferenceKey =
  | "preferences.settings"
  | "preferences.dataSecurity"
  | "preferences.general"
  | "preferences.usage"
  | "preferences.appearance"
  | "preferences.dataImport"
  | "preferences.dataManage";

const GROUPS: { label: PreferenceKey; items: { id: SectionId; label: PreferenceKey; icon: LucideIcon }[] }[] = [
  {
    label: "preferences.settings",
    items: [
      { id: "general", label: "preferences.general", icon: SlidersHorizontal },
      { id: "usage", label: "preferences.usage", icon: Gauge },
      { id: "appearance", label: "preferences.appearance", icon: Palette },
    ],
  },
  {
    label: "preferences.dataSecurity",
    items: [
      { id: "import", label: "preferences.dataImport", icon: Download },
      { id: "manage", label: "preferences.dataManage", icon: Database },
    ],
  },
];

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

function SettingsPanel({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [section, setSection] = useState<SectionId>("general");
  const [session, setSession] = useState<RemoteSession | null>(() => loadSession());
  const [preview, setPreview] = useState<AttachmentData | null>(null);
  useEffect(() => subscribeSession(setSession), []);
  const [query, setQuery] = useState("");
  const [fontStep, setFontStep] = useState(2);
  const [wide, setWide] = useState(readWidePage);
  const [syncEnabled, setSyncEnabled] = useState(() => readSyncSettings().enabled);
  const locale = appLocale();
  useEffect(() => subscribeWidePage(setWide), []);
  useEffect(() => subscribeSyncSettings((next) => setSyncEnabled(next.enabled)), []);
  const needle = query.trim().toLowerCase();
  const groups = GROUPS.map((group) => {
    const groupHit = t(group.label).toLowerCase().includes(needle);
    return {
      ...group,
      items: group.items.filter((item) => !needle || groupHit || t(item.label).toLowerCase().includes(needle)),
    };
  }).filter((group) => group.items.length > 0);
  return (
    <div className="relative flex h-full min-h-0">
      <nav className="flex w-60 shrink-0 flex-col border-r border-border bg-sidebar px-3 py-4" aria-label={t("preferences.open")}>
        <div className="relative mb-4">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("preferences.search")} aria-label={t("preferences.search")} className="h-9 bg-background pl-8" />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {groups.length === 0 ? <p className="px-2.5 py-2 text-sm text-muted-foreground">{t("preferences.noMatch")}</p> : null}
          {groups.map((group) => (
            <div key={group.label} className="mt-5 first:mt-1">
              <div className="px-2.5 pb-1.5 text-xs text-muted-foreground">{t(group.label)}</div>
              <div className="space-y-0.5">
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={cn(
                    "flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm",
                    section === item.id ? "bg-sidebar-accent font-medium text-foreground" : "text-foreground/80 hover:bg-sidebar-accent/70",
                  )}
                  aria-current={section === item.id ? "page" : undefined}
                  onClick={() => setSection(item.id)}
                >
                  <item.icon size={16} className={section === item.id ? "text-foreground" : "text-muted-foreground"} />
                  {t(item.label)}
                </button>
              ))}
              </div>
            </div>
          ))}
        </div>
      </nav>
      <section className="relative min-w-0 flex-1 overflow-y-auto bg-muted/30 p-6">
        <button type="button" className="absolute top-3 right-3 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t("preferences.close")} onClick={onClose}>
          <X size={16} />
        </button>
        {section === "general" ? (
          <GeneralSection locale={locale} fontStep={fontStep} onFontStep={setFontStep} />
        ) : section === "usage" ? (
          <UsageSection onOpenFile={setPreview} />
        ) : section === "appearance" ? (
          <AppearanceSection wide={wide} />
        ) : section === "manage" ? (
          <ManageSection syncEnabled={syncEnabled} />
        ) : (
          <LaterSection title={t(SECTION_TITLE[section])} hint={t(SECTION_HINT[section])} />
        )}
      </section>
      <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null); }}>
        <DialogContent
          className="z-[60] flex h-[min(40rem,calc(100vh-4rem))] w-[min(64rem,calc(100%-3rem))] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
          overlayClassName="z-[60]"
          onEscapeKeyDown={(event) => event.stopPropagation()}
        >
          {preview ? (
            <>
              <DialogTitle className="sr-only">{preview.name}</DialogTitle>
              <DialogDescription className="sr-only">{preview.name}</DialogDescription>
              <FileViewer key={preview.fileId} file={preview} session={session} fill onClose={() => setPreview(null)} className="min-h-0 flex-1" />
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const SECTION_TITLE = {
  import: "preferences.dataImport",
} as const;

const SECTION_HINT = {
  import: "preferences.importHint",
} as const;

const FONT_STEPS = ["preferences.fontSizeSmall", "preferences.fontSizeSmaller", "preferences.fontSizeDefault", "preferences.fontSizeLarger", "preferences.fontSizeLarge"] as const;

function GeneralSection({ locale, fontStep, onFontStep }: { locale: AppLocale; fontStep: number; onFontStep: (step: number) => void }) {
  const { t } = useTranslation();
  const [spell, setSpell] = useState(readSpellcheck);
  useEffect(() => subscribeSpellcheck(setSpell), []);
  return (
    <div>
      <h2 className="mb-3 px-1 text-sm text-muted-foreground">{t("preferences.general")}</h2>
      <div className="rounded-xl bg-background px-5 shadow-sm ring-1 ring-border/60">
      <SettingRow label={t("preferences.language")} hint={t("preferences.languageHint")}>
        <Select value={locale} onValueChange={(value) => void setAppLocale(value as AppLocale)}>
          <SelectTrigger className="w-40" aria-label={t("preferences.language")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="z-[80]">
            {APP_LOCALES.map((id) => (
              <SelectItem key={id} value={id}>
                {LOCALE_NATIVE[id]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingRow label={t("preferences.fontSize")} hint={t("preferences.fontSizeHint")}>
        <FontSizeStep value={fontStep} onChange={onFontStep} label={t("preferences.fontSize")} valueText={t(FONT_STEPS[fontStep] ?? "preferences.fontSizeDefault")} />
      </SettingRow>
      <SettingRow label={t("preferences.spellcheck")} hint={t("preferences.spellcheckHint")}>
        <Switch checked={spell} onCheckedChange={writeSpellcheck} aria-label={t("preferences.spellcheck")} />
      </SettingRow>
      </div>
    </div>
  );
}

function AppearanceSection({ wide }: { wide: boolean }) {
  const { t } = useTranslation();
  return (
    <div>
      <h2 className="mb-3 px-1 text-sm text-muted-foreground">{t("preferences.appearance")}</h2>
      <div className="rounded-xl bg-background px-5 shadow-sm ring-1 ring-border/60">
        <SettingRow label={t("preferences.widePage")} hint={t("preferences.widePageHint")}>
          <Switch checked={wide} onCheckedChange={writeWidePage} aria-label={t("preferences.widePage")} />
        </SettingRow>
      </div>
    </div>
  );
}

function ManageSection({ syncEnabled }: { syncEnabled: boolean }) {
  const { t } = useTranslation();
  return (
    <div>
      <h2 className="mb-3 px-1 text-sm text-muted-foreground">{t("preferences.dataManage")}</h2>
      <div className="rounded-xl bg-background px-5 shadow-sm ring-1 ring-border/60">
        <SettingRow label={t("preferences.allowSync")} hint={t("preferences.allowSyncHint")}>
          <Switch checked={syncEnabled} onCheckedChange={(enabled) => writeSyncSettings({ enabled })} aria-label={t("preferences.allowSync")} />
        </SettingRow>
      </div>
    </div>
  );
}

function FontSizeStep({ value, onChange, label, valueText }: { value: number; onChange: (step: number) => void; label: string; valueText: string }) {
  const { t } = useTranslation();
  const last = FONT_STEPS.length - 1;
  const labels = [...FONT_STEPS].reverse();
  const at = last - value;
  return (
    <div className="w-72">
      <input
        type="range"
        min={0}
        max={last}
        step={1}
        value={at}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={FONT_STEPS.length}
        aria-valuenow={value + 1}
        aria-valuetext={valueText}
        onChange={(event) => onChange(last - Number(event.target.value))}
        className="m-0 h-4 w-full cursor-pointer appearance-none bg-transparent [&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-background [&::-moz-range-thumb]:shadow-[0_0_0_1px_var(--foreground)] [&::-moz-range-track]:h-0.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-border [&::-webkit-slider-runnable-track]:h-0.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-border [&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-background [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_var(--foreground)]"
      />
      <div className="relative mt-1 h-4 text-[11px] leading-4 text-muted-foreground">
        {labels.map((step, index) => (
          <span
            key={step}
            className={cn("absolute -translate-x-1/2 whitespace-nowrap", index === at ? "font-medium text-foreground" : undefined)}
            style={{ left: `calc(0.4375rem + (100% - 0.875rem) * ${index} / ${last})` }}
          >
            {t(step)}
          </span>
        ))}
      </div>
    </div>
  );
}

const USAGE_PERIODS: UsagePeriod[] = ["month", "quarter", "year"];

const PERIOD_LABEL: Record<UsagePeriod, "preferences.usageMonth" | "preferences.usageQuarter" | "preferences.usageYear"> = {
  month: "preferences.usageMonth",
  quarter: "preferences.usageQuarter",
  year: "preferences.usageYear",
};

const LINE_TAB = "h-full flex-none rounded-none px-0.5 group-data-horizontal/tabs:after:bottom-0";

function UsageSection({ onOpenFile }: { onOpenFile: (file: AttachmentData) => void }) {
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
    return <StorageDetail session={session} count={storage.count} bytes={storage.bytes} onBack={() => setDetail(false)} onOpenFile={onOpenFile} />;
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
  count,
  bytes,
  onBack,
  onOpenFile,
}: {
  session: RemoteSession;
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
    loadUsageFiles(session, page)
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
  }, [session, page]);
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

function LaterSection({ title, hint }: { title: string; hint: string }) {
  const { t } = useTranslation();
  return (
    <div>
      <h2 className="mb-3 px-1 text-sm text-muted-foreground">{title}</h2>
      <div className="rounded-xl bg-background px-5 py-4 shadow-sm ring-1 ring-border/60">
        <div className="text-sm font-medium text-foreground">{title}</div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{hint}</p>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">{t("preferences.comingLater")}</p>
      </div>
    </div>
  );
}

function SettingRow({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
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

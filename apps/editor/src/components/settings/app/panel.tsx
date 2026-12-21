import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Database, Download, Gauge, Palette, Search, SlidersHorizontal, X, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { appLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { readWidePage, subscribeWidePage } from "@/store/pageWidth";
import { readSyncSettings, subscribeSyncSettings } from "@/store/syncSettings";
import { loadSession, subscribeSession, type RemoteSession } from "@/store/remoteStore";
import { FileViewer } from "@/components/shared/file-viewer";
import type { AttachmentData } from "@/store/fileStore";
import { AppearanceSection } from "./appearance";
import { GeneralSection } from "./general";
import { ManageSection } from "./manage";
import { LaterSection } from "./rows";
import { UsageSection } from "./usage";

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

export function SettingsPanel({ onClose }: { onClose: () => void }) {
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
          <LaterSection title={t("preferences.dataImport")} hint={t("preferences.importHint")} later={t("preferences.comingLater")} />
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

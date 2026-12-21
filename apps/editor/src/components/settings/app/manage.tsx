import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import { writeSyncSettings } from "@/store/syncSettings";
import { SettingRow } from "./rows";

export function ManageSection({ syncEnabled }: { syncEnabled: boolean }) {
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

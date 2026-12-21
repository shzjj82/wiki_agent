import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import { writeWidePage } from "@/store/pageWidth";
import { SettingRow } from "./rows";

export function AppearanceSection({ wide }: { wide: boolean }) {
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

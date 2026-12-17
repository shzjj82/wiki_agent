import { useTranslation } from "react-i18next";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { appLocale, type AppLocale } from "@/i18n";
import { APP_LOCALES, LOCALE_NATIVE } from "@/i18n/resolveLocale";

type Props = {
  onChange: (locale: AppLocale) => void;
};

export function LanguageSwitch({ onChange }: Props) {
  const { t } = useTranslation();
  const locale = appLocale();
  return (
    <Select value={locale} onValueChange={(value) => value !== locale && onChange(value as AppLocale)}>
      <SelectTrigger className="w-32" aria-label={t("common.language")}>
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
  );
}

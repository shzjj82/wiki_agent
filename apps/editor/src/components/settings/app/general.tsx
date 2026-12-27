import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { setAppLocale, type AppLocale } from "@/i18n";
import { APP_LOCALES, LOCALE_NATIVE } from "@/i18n/resolveLocale";
import { cn } from "@/lib/utils";
import { readFontStep, writeFontStep } from "@/store/fontSize";
import { readSpellcheck, subscribeSpellcheck, writeSpellcheck } from "@/store/spellcheck";
import { SettingRow } from "./rows";

const FONT_STEPS = ["preferences.fontSizeSmall", "preferences.fontSizeSmaller", "preferences.fontSizeDefault", "preferences.fontSizeLarger", "preferences.fontSizeLarge"] as const;

export function GeneralSection({ locale }: { locale: AppLocale }) {
  const { t } = useTranslation();
  const [spell, setSpell] = useState(readSpellcheck);
  const [fontStep, setFontStep] = useState(readFontStep);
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
      <SettingRow stacked label={t("preferences.fontSize")} hint={t("preferences.fontSizeHint")}>
        <FontSizeStep value={fontStep} onChange={(step) => {
          setFontStep(step);
          writeFontStep(step);
        }} label={t("preferences.fontSize")} valueText={t(FONT_STEPS[fontStep] ?? "preferences.fontSizeDefault")} />
      </SettingRow>
      <SettingRow label={t("preferences.spellcheck")} hint={t("preferences.spellcheckHint")}>
        <Switch checked={spell} onCheckedChange={writeSpellcheck} aria-label={t("preferences.spellcheck")} />
      </SettingRow>
      </div>
    </div>
  );
}

function FontSizeStep({ value, onChange, label, valueText }: { value: number; onChange: (step: number) => void; label: string; valueText: string }) {
  const { t } = useTranslation();
  const last = FONT_STEPS.length - 1;
  return (
    <div className="w-72">
      <input
        type="range"
        min={0}
        max={last}
        step={1}
        value={value}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={FONT_STEPS.length}
        aria-valuenow={value + 1}
        aria-valuetext={valueText}
        onChange={(event) => onChange(Number(event.target.value))}
        className="m-0 h-4 w-full cursor-pointer appearance-none bg-transparent [&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-background [&::-moz-range-thumb]:shadow-[0_0_0_1px_var(--foreground)] [&::-moz-range-track]:h-0.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-border [&::-webkit-slider-runnable-track]:h-0.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-border [&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-background [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_var(--foreground)]"
      />
      <div className="relative mt-1 h-4 text-[11px] leading-4 text-muted-foreground">
        {FONT_STEPS.map((step, index) => (
          <span
            key={step}
            className={cn("absolute -translate-x-1/2 whitespace-nowrap", index === value ? "font-medium text-foreground" : undefined)}
            style={{ left: `calc(0.4375rem + (100% - 0.875rem) * ${index} / ${last})` }}
          >
            {t(step)}
          </span>
        ))}
      </div>
    </div>
  );
}

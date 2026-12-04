export const APP_LOCALES = ["zh", "zh-Hant", "en", "ja", "ko"] as const;

export type AppLocale = (typeof APP_LOCALES)[number];

/** 下拉里用语言自己的名字，不跟着界面语言翻译。 */
export const LOCALE_NATIVE: Record<AppLocale, string> = {
  zh: "简体中文",
  "zh-Hant": "繁體中文",
  en: "English",
  ja: "日本語",
  ko: "한국어",
};

export const LOCALE_HTML: Record<AppLocale, string> = {
  zh: "zh-CN",
  "zh-Hant": "zh-Hant",
  en: "en",
  ja: "ja",
  ko: "ko",
};

/** 把系统或浏览器给出的语言标签收成应用支持的一种。对不上就返回空。 */
export function matchLocale(tag: string | null | undefined): AppLocale | null {
  if (!tag) {
    return null;
  }
  const primary = tag.trim().toLowerCase().replace(/_/g, "-").split(".")[0];
  if (!primary) {
    return null;
  }
  if (primary.startsWith("zh")) {
    if (primary.includes("hant") || /(?:^|-)(?:tw|hk|mo)(?:-|$)/.test(primary)) {
      return "zh-Hant";
    }
    return "zh";
  }
  if (primary === "ja" || primary.startsWith("ja-")) {
    return "ja";
  }
  if (primary === "ko" || primary.startsWith("ko-")) {
    return "ko";
  }
  if (primary === "en" || primary.startsWith("en-")) {
    return "en";
  }
  return null;
}

/**
 * 默认语言：用户在设置里选过的优先，其次系统语言，最后浏览器语言。
 * 都对不上支持的语言时用简体中文。
 */
export function resolveLocale(input: { stored?: string | null; system?: string | null; browser?: readonly string[] }): AppLocale {
  const stored = matchLocale(input.stored);
  if (stored) {
    return stored;
  }
  const system = matchLocale(input.system);
  if (system) {
    return system;
  }
  for (const tag of input.browser ?? []) {
    const hit = matchLocale(tag);
    if (hit) {
      return hit;
    }
  }
  return "zh";
}

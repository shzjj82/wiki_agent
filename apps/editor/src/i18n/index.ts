import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "./locales/en";
import { ja } from "./locales/ja";
import { ko } from "./locales/ko";
import { zh } from "./locales/zh";
import { zhHant } from "./locales/zh-Hant";
import { LOCALE_HTML, matchLocale, resolveLocale, type AppLocale } from "./resolveLocale";

export type { AppLocale } from "./resolveLocale";
export { APP_LOCALES, LOCALE_HTML, LOCALE_NATIVE } from "./resolveLocale";

const LOCALE_KEY = "editor:locale";

declare module "i18next" {
  interface CustomTypeOptions {
    resources: { translation: typeof zh };
  }
}

function readStored(): string | null {
  try {
    return localStorage.getItem(LOCALE_KEY);
  } catch {
    return null;
  }
}

function browserTags(): string[] {
  if (typeof navigator === "undefined") {
    return [];
  }
  const list = navigator.languages?.length ? [...navigator.languages] : [];
  if (navigator.language) {
    list.push(navigator.language);
  }
  return list;
}

/** 启动时先用用户设置或浏览器语言。系统语言要等桌面端接口，在第一次绘制前补上。 */
function initialLocale(): AppLocale {
  return resolveLocale({ stored: readStored(), system: null, browser: browserTags() });
}

async function readSystemLocale(): Promise<string | null> {
  const internals = (window as Window & { __TAURI_INTERNALS__?: { invoke?: (cmd: string) => Promise<unknown> } }).__TAURI_INTERNALS__;
  if (!internals?.invoke) {
    return null;
  }
  try {
    const value = await internals.invoke("system_locale");
    return typeof value === "string" && value.trim() ? value : null;
  } catch {
    return null;
  }
}

function syncDocument() {
  document.documentElement.lang = LOCALE_HTML[appLocale()];
  document.title = i18n.t("app.title");
}

/** 桌面端系统菜单跟界面语言走同一套文案 */
function syncNativeMenu() {
  const internals = (window as Window & { __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
  if (!internals?.invoke) {
    return;
  }
  const menu = i18n.getResourceBundle(appLocale(), "translation") as typeof zh | undefined;
  const labels = menu?.nativeMenu;
  if (!labels) {
    return;
  }
  void internals.invoke("set_native_menu_locale", {
    labels: {
      checkUpdate: i18n.t("appUpdate.check"),
      ...labels,
    },
  });
}

void i18n.use(initReactI18next).init({
  resources: {
    zh: { translation: zh },
    "zh-Hant": { translation: zhHant },
    en: { translation: en },
    ja: { translation: ja },
    ko: { translation: ko },
  },
  lng: initialLocale(),
  fallbackLng: "zh",
  supportedLngs: ["zh", "zh-Hant", "en", "ja", "ko"],
  nonExplicitSupportedLngs: false,
  interpolation: { escapeValue: false },
  initAsync: false,
});
syncDocument();
syncNativeMenu();
i18n.on("languageChanged", () => {
  syncDocument();
  syncNativeMenu();
});

export function appLocale(): AppLocale {
  return matchLocale(i18n.resolvedLanguage || i18n.language) ?? "zh";
}

/** 用户在设置里选定的语言。写入本地后，下次启动不再跟随系统或浏览器。 */
export async function setAppLocale(locale: AppLocale) {
  localStorage.setItem(LOCALE_KEY, locale);
  await i18n.changeLanguage(locale);
}

/**
 * 没有用户设置时，用系统语言盖过一开始的浏览器语言。
 * 不写入本地，这样换了系统语言后下次仍会跟着走。
 */
export async function settleLocale() {
  if (matchLocale(readStored())) {
    return;
  }
  const next = resolveLocale({ stored: null, system: await readSystemLocale(), browser: browserTags() });
  if (next !== appLocale()) {
    await i18n.changeLanguage(next);
  }
}

/** 组件外（store、lib、Editor.js 工具）用；组件内用 useTranslation 才能随语言切换重渲染 */
export const t = i18n.t.bind(i18n);

const UNTITLED = new Set<string>([zh.common.untitled, zhHant.common.untitled, en.common.untitled, ja.common.untitled, ko.common.untitled]);

/** 没写标题的页面会把当时语言的「无标题」存进数据，显示时统一换成当前语言 */
export function pageTitle(title: string | undefined | null): string {
  const text = title?.trim() ?? "";
  return text && !UNTITLED.has(text) ? text : t("common.untitled");
}

export default i18n;

import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { zh } from "./locales/zh";
import { LOCALE_HTML, matchLocale, resolveLocale, type AppLocale } from "./resolveLocale";

export type { AppLocale } from "./resolveLocale";
export { APP_LOCALES, LOCALE_HTML, LOCALE_NATIVE } from "./resolveLocale";

const LOCALE_KEY = "editor:locale";

declare module "i18next" {
  interface CustomTypeOptions {
    resources: { translation: typeof zh };
  }
}

const LOADERS: Record<Exclude<AppLocale, "zh">, () => Promise<typeof zh>> = {
  "zh-Hant": () => import("./locales/zh-Hant").then((m) => m.zhHant as typeof zh),
  en: () => import("./locales/en").then((m) => m.en as typeof zh),
  ja: () => import("./locales/ja").then((m) => m.ja as typeof zh),
  ko: () => import("./locales/ko").then((m) => m.ko as typeof zh),
};

const pendingLoads = new Map<AppLocale, Promise<void>>();

/** 按需加载非默认语言包，避免把 5 份完整文案全打进首屏 JS。 */
export async function loadLocaleBundle(locale: AppLocale): Promise<void> {
  if (locale === "zh" || i18n.hasResourceBundle(locale, "translation")) {
    return;
  }
  let task = pendingLoads.get(locale);
  if (!task) {
    task = LOADERS[locale]()
      .then((bundle) => {
        i18n.addResourceBundle(locale, "translation", bundle, true, true);
      })
      .finally(() => {
        pendingLoads.delete(locale);
      });
    pendingLoads.set(locale, task);
  }
  await task;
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

const bootLocale = initialLocale();

void i18n.use(initReactI18next).init({
  resources: {
    zh: { translation: zh },
  },
  lng: "zh",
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

/** 若初始语言不是简体中文，在首屏渲染前拉取对应语言包，避免先闪中文再切语言。 */
export async function ensureInitialLocale(): Promise<void> {
  if (bootLocale === "zh") {
    return;
  }
  await loadLocaleBundle(bootLocale);
  await i18n.changeLanguage(bootLocale);
}

export function appLocale(): AppLocale {
  return matchLocale(i18n.resolvedLanguage || i18n.language) ?? "zh";
}

/** 用户在设置里选定的语言。写入本地后，下次启动不再跟随系统或浏览器。 */
export async function setAppLocale(locale: AppLocale) {
  localStorage.setItem(LOCALE_KEY, locale);
  await loadLocaleBundle(locale);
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
    await loadLocaleBundle(next);
    await i18n.changeLanguage(next);
  }
}

/** 组件外（store、lib、Editor.js 工具）用；组件内用 useTranslation 才能随语言切换重渲染 */
export const t = i18n.t.bind(i18n);

const UNTITLED = new Set<string>(["无标题", "無標題", "Untitled", "無題", "제목 없음"]);

/** 没写标题的页面会把当时语言的「无标题」存进数据，显示时统一换成当前语言 */
export function pageTitle(title: string | undefined | null): string {
  const text = title?.trim() ?? "";
  return text && !UNTITLED.has(text) ? text : t("common.untitled");
}

export default i18n;

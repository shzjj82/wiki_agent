import { describe, expect, it } from "vitest";
import { matchLocale, resolveLocale } from "@/i18n/resolveLocale";

describe("默认语言", () => {
  it("用户设置优先于系统和浏览器", () => {
    expect(resolveLocale({ stored: "en", system: "ja-JP", browser: ["ko-KR"] })).toBe("en");
    expect(resolveLocale({ stored: "zh-Hant", system: "zh-CN", browser: ["en-US"] })).toBe("zh-Hant");
  });

  it("没有用户设置时用系统语言", () => {
    expect(resolveLocale({ stored: null, system: "ja_JP.UTF-8", browser: ["en-US", "zh-CN"] })).toBe("ja");
    expect(resolveLocale({ system: "zh-Hant-TW", browser: ["en"] })).toBe("zh-Hant");
    expect(resolveLocale({ system: "ko-KR", browser: ["en-US"] })).toBe("ko");
  });

  it("系统语言不支持时顺着浏览器语言列表找", () => {
    expect(resolveLocale({ system: "fr-FR", browser: ["de", "ja-JP", "en"] })).toBe("ja");
    expect(resolveLocale({ browser: ["zh-TW", "en-US"] })).toBe("zh-Hant");
    expect(resolveLocale({ browser: ["zh-Hans-CN"] })).toBe("zh");
  });

  it("都对不上时用简体中文", () => {
    expect(resolveLocale({ stored: "fr", system: "de-DE", browser: ["pt-BR"] })).toBe("zh");
    expect(resolveLocale({})).toBe("zh");
  });

  it("识别常见语言标签", () => {
    expect(matchLocale("zh_HK")).toBe("zh-Hant");
    expect(matchLocale("zh-MO")).toBe("zh-Hant");
    expect(matchLocale("en_US.UTF-8")).toBe("en");
    expect(matchLocale("ja")).toBe("ja");
    expect(matchLocale("")).toBeNull();
    expect(matchLocale("fr")).toBeNull();
  });
});

/** Notion 的一组颜色。文字用深色，背景用同一色相的浅底。第一项是默认。 */
export const PALETTE = [
  { key: "blockEditor.colorDefault", slug: "default", en: "Default", text: null, background: null },
  { key: "blockEditor.colorGray", slug: "gray", en: "Gray", text: "#787774", background: "#f1f1ef" },
  { key: "blockEditor.colorBrown", slug: "brown", en: "Brown", text: "#9f6b53", background: "#f4eeee" },
  { key: "blockEditor.colorOrange", slug: "orange", en: "Orange", text: "#d9730d", background: "#fbecdd" },
  { key: "blockEditor.colorYellow", slug: "yellow", en: "Yellow", text: "#cb912f", background: "#fbf3db" },
  { key: "blockEditor.colorGreen", slug: "green", en: "Green", text: "#448361", background: "#edf3ec" },
  { key: "blockEditor.colorBlue", slug: "blue", en: "Blue", text: "#337ea9", background: "#e7f3f8" },
  { key: "blockEditor.colorPurple", slug: "purple", en: "Purple", text: "#9065b0", background: "#f6f3f9" },
  { key: "blockEditor.colorPink", slug: "pink", en: "Pink", text: "#c14c8a", background: "#faf1f5" },
  { key: "blockEditor.colorRed", slug: "red", en: "Red", text: "#d44c47", background: "#fdebec" },
] as const;

export type PaletteKind = "text" | "background";
export type PaletteItem = (typeof PALETTE)[number];

const COLOR_ZH: Record<PaletteItem["slug"], string> = {
  default: "默认",
  gray: "灰色",
  brown: "棕色",
  orange: "橙色",
  yellow: "黄色",
  green: "绿色",
  blue: "蓝色",
  purple: "紫色",
  pink: "粉色",
  red: "红色",
};

/** 斜杠菜单标题只跟当前语言走，不把中英文写在同一行。 */
export function slashColorTitle(item: PaletteItem, kind: PaletteKind): string {
  return kind === "text" ? item.en : `${item.en} background`;
}

export function slashColorTitleZh(item: PaletteItem, kind: PaletteKind): string {
  return kind === "text" ? COLOR_ZH[item.slug] : `${COLOR_ZH[item.slug]}背景`;
}

const COLOR_NAMES = {
  "zh-Hant": { default: "預設", gray: "灰色", brown: "棕色", orange: "橙色", yellow: "黃色", green: "綠色", blue: "藍色", purple: "紫色", pink: "粉色", red: "紅色" },
  ja: { default: "標準", gray: "グレー", brown: "ブラウン", orange: "オレンジ", yellow: "イエロー", green: "グリーン", blue: "ブルー", purple: "パープル", pink: "ピンク", red: "レッド" },
  ko: { default: "기본", gray: "회색", brown: "갈색", orange: "주황", yellow: "노랑", green: "초록", blue: "파랑", purple: "보라", pink: "분홍", red: "빨강" },
} as const;

export function slashColorToolNamesZh(): Record<string, string> {
  return slashColorToolNames("zh");
}

/** 斜杠菜单里的颜色名。英文环境沿用原文。 */
export function slashColorToolNames(locale: "zh" | "zh-Hant" | "ja" | "ko"): Record<string, string> {
  const names: Record<string, string> = {};
  for (const item of PALETTE) {
    const label = locale === "zh" ? COLOR_ZH[item.slug] : COLOR_NAMES[locale][item.slug];
    const background = locale === "ko" ? `${label} 배경` : locale === "ja" ? `${label}の背景` : `${label}背景`;
    names[slashColorTitle(item, "text")] = label;
    names[slashColorTitle(item, "background")] = background;
  }
  return names;
}

export function paintedPlaceholder(kind: PaletteKind, value: string | null): string {
  if (!value) {
    return "";
  }
  const style = kind === "text" ? `color:${value}` : `background-color:${value}`;
  return `<span class="cdx-color" style="${style}">\u200b</span>`;
}

export function paletteIcon(kind: PaletteKind, color: string | null): string {
  if (kind === "text") {
    const fill = color ?? "#191919";
    return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><text x="12" y="17" text-anchor="middle" font-size="14" font-weight="700" fill="${fill}">A</text></svg>`;
  }
  const fill = color ?? "#ffffff";
  const stroke = color ? "none" : "rgba(15,15,15,0.24)";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="3" fill="${fill}" stroke="${stroke}"/></svg>`;
}

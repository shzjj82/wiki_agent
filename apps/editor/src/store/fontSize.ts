/** 正文字号是本机显示偏好，不跟页面内容一起同步。样式里的正文和标题都乘上这个比例。 */
const KEY = "editor:font-step";
const SCALES = [0.875, 0.9375, 1, 1.125, 1.25] as const;
export const DEFAULT_FONT_STEP = 2;

function clampStep(value: number): number {
  return Number.isInteger(value) && value >= 0 && value < SCALES.length ? value : DEFAULT_FONT_STEP;
}

export function readFontStep(): number {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === null ? DEFAULT_FONT_STEP : clampStep(Number(raw));
  } catch {
    return DEFAULT_FONT_STEP;
  }
}

export function applyFontStep(step = readFontStep()): void {
  document.documentElement.style.setProperty("--editor-font-scale", String(SCALES[clampStep(step)]));
}

export function writeFontStep(step: number): void {
  const next = clampStep(step);
  try {
    localStorage.setItem(KEY, String(next));
  } catch {
    // 隐私模式写不进去时，这一次调整仍然作用到当前页面。
  }
  applyFontStep(next);
}

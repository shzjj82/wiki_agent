export const MOBILE_MAX_WIDTH = 767;
export const MOBILE_QUERY = `(max-width: ${MOBILE_MAX_WIDTH}px)`;

/** 划词栏、颜色面板：没有 matchMedia 时当作桌面。 */
export function isMobileViewport(): boolean {
  return window.matchMedia?.(MOBILE_QUERY).matches ?? false;
}

/** 链接工具条：窗口不存在时当作桌面，并且不用可选调用。 */
export function isMobileSheet(): boolean {
  return typeof window !== "undefined" && window.matchMedia(MOBILE_QUERY).matches;
}

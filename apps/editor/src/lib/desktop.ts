type TauriInternals = { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };

/** 桌面壳里能调 Tauri invoke。 */
export function isDesktopApp(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const internals = (window as Window & { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  return Boolean(internals?.invoke);
}

/** 桌面壳标记存在即可，不要求 invoke 已经挂上。 */
export function isDesktopShell(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

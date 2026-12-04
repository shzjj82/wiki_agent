/** 去掉可能带上的 v 前缀，方便和版本号比较。 */
export function normalizeAppVersion(version: string | null | undefined): string {
  return (version ?? "").trim().replace(/^v/i, "");
}

/** 当前包和线上发布不是同一个版本。 */
export function isOutdatedAppVersion(current: string, latest: string): boolean {
  const now = normalizeAppVersion(current);
  const next = normalizeAppVersion(latest);
  return Boolean(now && next && now !== next);
}

/** 当前包比目标版本旧，并且这次还没为那个版本处理过。 */
export function needsWebReload(current: string, latest: string, alreadyTried: string | null): boolean {
  if (!isOutdatedAppVersion(current, latest)) {
    return false;
  }
  return alreadyTried !== normalizeAppVersion(latest);
}

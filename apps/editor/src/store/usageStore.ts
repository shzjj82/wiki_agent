import { request, type RemoteSession } from "@/store/remoteStore";

export type UsagePeriod = "month" | "quarter" | "year";

export type UsageFile = {
  key: string;
  name: string;
  size: number;
  contentType: string;
  createdAt: string;
};

export type UsageSnapshot = {
  period: UsagePeriod;
  from: string;
  to: string;
  tokens: { prompt: number; completion: number; total: number };
  storage: { bytes: number; count: number; files: UsageFile[] };
};

export async function loadUsage(session: RemoteSession, period: UsagePeriod): Promise<UsageSnapshot> {
  return request<UsageSnapshot>(session, "GET", `/wiki/usage?period=${period}`);
}

/** 字节数收成 B / KB / MB / GB。不足 1KB 时不带小数。 */
export function formatBytes(size: number): string {
  const bytes = Number.isFinite(size) && size > 0 ? size : 0;
  if (bytes < 1024) return `${Math.floor(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

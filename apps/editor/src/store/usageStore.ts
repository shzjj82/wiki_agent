import { request, type RemoteSession } from "@/store/remoteStore";

export type UsagePeriod = "month" | "quarter" | "year";

export type UsageFile = {
  key: string;
  name: string;
  size: number;
  contentType: string;
  url: string;
  createdAt: string;
};

export type UsageSnapshot = {
  period: UsagePeriod;
  from: string;
  to: string;
  tokens: { prompt: number; completion: number; total: number };
  storage: { bytes: number; count: number; page?: number; pageSize?: number; pages?: number; files?: UsageFile[] };
};

export type UsageFilePage = {
  page: number;
  pageSize: number;
  pages: number;
  count: number;
  files: UsageFile[];
};

const FILE_PAGE_SIZE = 20;

export async function loadUsage(session: RemoteSession, period: UsagePeriod): Promise<UsageSnapshot> {
  return request<UsageSnapshot>(session, "GET", `/wiki/usage?period=${period}&files=0`);
}

export async function loadUsageFiles(session: RemoteSession, page: number): Promise<UsageFilePage> {
  const data = await request<UsageSnapshot>(session, "GET", `/wiki/usage?period=month&page=${page}&pageSize=${FILE_PAGE_SIZE}`);
  return {
    page: data.storage.page ?? page,
    pageSize: data.storage.pageSize ?? FILE_PAGE_SIZE,
    pages: data.storage.pages ?? 1,
    count: data.storage.count,
    files: data.storage.files ?? [],
  };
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

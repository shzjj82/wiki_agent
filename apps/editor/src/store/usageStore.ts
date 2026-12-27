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

export async function loadUsageFiles(session: RemoteSession, period: UsagePeriod, page: number): Promise<UsageFilePage> {
  const data = await request<UsageSnapshot>(session, "GET", `/wiki/usage?period=${period}&page=${page}&pageSize=${FILE_PAGE_SIZE}`);
  return {
    page: data.storage.page ?? page,
    pageSize: data.storage.pageSize ?? FILE_PAGE_SIZE,
    pages: data.storage.pages ?? 1,
    count: data.storage.count,
    files: data.storage.files ?? [],
  };
}

export { formatUsageBytes as formatBytes } from "@/lib/formatBytes";

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchAllTodos } from "@/store/notifyStore";
import { buildNotifySocketUrl, socketBases } from "@/store/notifySocket";
import type { RemoteSession } from "@/store/remoteStore";

const session = { token: "t", refreshToken: "r", expiresAt: 0, user: { id: "1", username: "u" } } as unknown as RemoteSession;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("todo paging", () => {
  it("超过一页时逐页取完", async () => {
    const pages: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        const page = Number(new URL(String(input), "http://localhost").searchParams.get("page"));
        pages.push(String(page));
        const size = page === 1 ? 100 : 30;
        const items = Array.from({ length: size }, (_row, index) => ({ id: `${page}-${index}` }));
        return new Response(JSON.stringify({ success: true, data: { items, total: 130 } }), { status: 200 });
      }),
    );
    const items = await fetchAllTodos(session, "status=pending");
    expect(items).toHaveLength(130);
    expect(pages).toEqual(["1", "2"]);
  });
});

describe("notify socket address", () => {
  it("先走同源，再退到公网网关", () => {
    expect(socketBases("https://wiki.example", false)[0]).toBe("https://wiki.example");
    expect(socketBases("https://wiki.example", false)).toHaveLength(2);
    expect(socketBases("http://localhost:5174", true)).toEqual(["http://localhost:5174"]);
  });

  it("https 页面使用 wss", () => {
    expect(buildNotifySocketUrl("a b", "https://wiki.example")).toMatch(/^wss:\/\/wiki\.example\/wiki\/notifications\/socket\?token=a/);
  });
});

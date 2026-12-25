import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorPage, PageNode } from "@/store/localStore";
import type { RemoteSession } from "@/store/remoteStore";

const listRemote = vi.fn();
const loadRemote = vi.fn();

vi.mock("@/store/remoteStore", () => ({
  listRemote: (...args: unknown[]) => listRemote(...args),
  loadRemote: (...args: unknown[]) => loadRemote(...args),
}));

const { loadRemoteCatalog } = await import("@/hooks/usePageCatalog");

const session: RemoteSession = {
  baseUrl: "",
  token: "token",
  username: "ada",
};

function node(id: string): PageNode {
  return { id, title: id, parentId: null, updatedAt: "2026-01-01T00:00:00.000Z" };
}

function page(id: string): EditorPage {
  return {
    id,
    title: id,
    parentId: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    body: { blocks: [] },
  };
}

describe("loadRemoteCatalog", () => {
  beforeEach(() => {
    listRemote.mockReset();
    loadRemote.mockReset();
  });

  it("loads the list and the preferred page together", async () => {
    let listStarted = 0;
    let loadStarted = 0;
    listRemote.mockImplementation(async () => {
      listStarted = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 40));
      return [node("a"), node("b")];
    });
    loadRemote.mockImplementation(async (_session: RemoteSession, id: string) => {
      loadStarted = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 40));
      return page(id);
    });

    const opened = await loadRemoteCatalog(session, "b");

    expect(opened.page?.id).toBe("b");
    expect(opened.nodes.map((item) => item.id)).toEqual(["a", "b"]);
    expect(Math.abs(listStarted - loadStarted)).toBeLessThan(30);
    expect(loadRemote).toHaveBeenCalledWith(session, "b");
  });

  it("falls back to the first page when the preferred page is gone", async () => {
    listRemote.mockResolvedValue([node("a"), node("b")]);
    loadRemote.mockImplementation(async (_session: RemoteSession, id: string) => {
      if (id === "missing") throw new Error("missing");
      return page(id);
    });

    const opened = await loadRemoteCatalog(session, "missing");

    expect(opened.page?.id).toBe("a");
    expect(loadRemote).toHaveBeenCalledWith(session, "missing");
    expect(loadRemote).toHaveBeenCalledWith(session, "a");
  });
});

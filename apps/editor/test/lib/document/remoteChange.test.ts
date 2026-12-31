import { describe, expect, it, vi } from "vitest";
import type { EditorJsDocument } from "@myblog/shared";
import { documentVersion, editorClientId, isNewerVersion } from "@/lib/document/version";
import { parseNotifySocketEvent } from "@/store/notifySocket";
import { bindPageRemoteChange } from "@/hooks/page-actions/remoteChange";
import type { PageActionHost, RemoteDocumentChange } from "@/hooks/page-actions/types";
import type { EditorPage, PageNode } from "@/lib/document/pageModel";

const doc = (text: string): EditorJsDocument => ({
  blocks: [{ id: "b1", type: "paragraph", data: { text } }],
});

function createMockHost(page: EditorPage, initialNodes: PageNode[] = []) {
  let remoteChange: RemoteDocumentChange | null = null;
  let nodes: PageNode[] = initialNodes.length
    ? initialNodes
    : [
        {
          id: page.id,
          title: page.title,
          parentId: page.parentId,
          updatedAt: page.updatedAt,
          version: page.version,
          teamId: page.teamId,
        },
      ];
  const hints: string[] = [];
  const host = {
    t: (key: string) => key,
    session: { baseUrl: "", token: "tok", username: "u1", accountId: "acc-1" },
    sessionRef: { current: { baseUrl: "", token: "tok", username: "u1", accountId: "acc-1" } },
    get nodes() {
      return nodes;
    },
    setNodes: vi.fn((updater: PageNode[] | ((prev: PageNode[]) => PageNode[])) => {
      nodes = typeof updater === "function" ? updater(nodes) : updater;
    }),
    setHint: vi.fn((value: string | ((prev: string) => string)) => {
      hints.push(typeof value === "function" ? value("") : value);
    }),
    setError: vi.fn(),
    setPage: vi.fn(),
    page,
    pageRef: { current: page },
    draftDirtyRef: { current: false },
    editorRef: { current: null },
    editorPageRef: { current: null },
    saveTimer: { current: 0 },
    baseRef: {
      current: {
        id: page.id,
        updatedAt: page.updatedAt,
        version: documentVersion(page),
        body: page.body,
      },
    },
    conflictRef: { current: null },
    setConflict: vi.fn(),
    get remoteChange() {
      return remoteChange;
    },
    setRemoteChange: vi.fn((next: RemoteDocumentChange | null | ((prev: RemoteDocumentChange | null) => RemoteDocumentChange | null)) => {
      remoteChange = typeof next === "function" ? next(remoteChange) : next;
    }),
    remoteChangeRef: { current: null as RemoteDocumentChange | null },
    ignoredVersionRef: { current: null as { pageId: string; version: number } | null },
    selfVersionsRef: { current: new Map<string, Set<number>>() },
    stale: () => false,
    patchSidebarNode: vi.fn(),
    refreshSidebar: vi.fn(async () => undefined),
    rememberClean: vi.fn(async () => undefined),
    showRemote: vi.fn(),
    persist: vi.fn(async () => true),
    refreshRemote: vi.fn(async () => null),
  } as unknown as PageActionHost;

  bindPageRemoteChange(host);
  return {
    host,
    getRemoteChange: () => remoteChange,
    getNodes: () => nodes,
    hints,
  };
}

describe("document version helpers", () => {
  it("从数字版本、数字字符串与 ISO 时间统一解析毫秒时间戳版本", () => {
    const ts = 1767148920123;
    expect(documentVersion(ts)).toBe(ts);
    expect(documentVersion(String(ts))).toBe(ts);
    expect(documentVersion(new Date(ts).toISOString())).toBe(ts);
    expect(documentVersion({ version: ts, updatedAt: "2020-01-01T00:00:00.000Z" })).toBe(ts);
    expect(documentVersion({ updatedAt: new Date(ts).toISOString() })).toBe(ts);
    expect(documentVersion("")).toBe(0);
    expect(documentVersion(null)).toBe(0);
  });

  it("仅在远端时间戳严格更大时判定为新版本", () => {
    expect(isNewerVersion(2000, 1000)).toBe(true);
    expect(isNewerVersion(1000, 1000)).toBe(false);
    expect(isNewerVersion(999, 1000)).toBe(false);
    expect(isNewerVersion(0, 1000)).toBe(false);
    expect(isNewerVersion(1000, 0)).toBe(true);
  });
});

describe("parseNotifySocketEvent", () => {
  it("解析文档实时变更事件并保留毫秒时间戳版本", () => {
    const parsed = parseNotifySocketEvent({
      type: "event",
      kind: "document",
      action: "updated",
      item: {
        id: "doc-1",
        title: "AI 改写后的标题",
        parentId: null,
        teamId: null,
        version: 1767148925000,
        updatedAt: "2026-12-31T02:42:05.000Z",
        actorId: "acc-1",
        clientId: null,
      },
    });
    expect(parsed).toEqual({
      type: "event",
      kind: "document",
      action: "updated",
      item: {
        id: "doc-1",
        title: "AI 改写后的标题",
        parentId: null,
        teamId: null,
        version: 1767148925000,
        updatedAt: "2026-12-31T02:42:05.000Z",
        actorId: "acc-1",
        clientId: null,
      },
    });
  });

  it("缺少 version 时回退到 updatedAt 毫秒时间戳，缺少 id 时忽略", () => {
    const iso = "2026-12-31T02:42:05.500Z";
    const parsed = parseNotifySocketEvent({
      type: "event",
      kind: "document",
      action: "updated",
      item: { id: "doc-2", title: "测试", updatedAt: iso },
    });
    expect(parsed?.type).toBe("event");
    if (parsed?.type === "event" && parsed.kind === "document") {
      expect(parsed.item.version).toBe(Date.parse(iso));
    }
    expect(
      parseNotifySocketEvent({
        type: "event",
        kind: "document",
        action: "updated",
        item: { title: "无 id" },
      }),
    ).toBeNull();
  });
});

describe("bindPageRemoteChange socket handling", () => {
  const baseTs = 1767148900000;
  const openPage: EditorPage = {
    id: "page-1",
    title: "原始标题",
    parentId: null,
    body: doc("原始内容"),
    updatedAt: new Date(baseTs).toISOString(),
    version: baseTs,
  };

  it("当前打开页面被外部（如 AI）更新且版本号更新时弹出变更提醒", async () => {
    const { host, getRemoteChange } = createMockHost(openPage);
    await host.handleDocumentSocketEvent({
      type: "event",
      kind: "document",
      action: "updated",
      item: {
        id: "page-1",
        title: "AI 改写版",
        parentId: null,
        teamId: null,
        version: baseTs + 5000,
        updatedAt: new Date(baseTs + 5000).toISOString(),
        actorId: "acc-1",
        clientId: null,
      },
    });
    expect(getRemoteChange()).toMatchObject({
      pageId: "page-1",
      action: "updated",
      title: "AI 改写版",
      currentVersion: baseTs,
      remoteVersion: baseTs + 5000,
      hasLocalChanges: false,
    });
  });

  it("忽略当前标签页自己保存产生的 socket 回声（clientId 或 selfVersion 命中）", async () => {
    const { host, getRemoteChange } = createMockHost(openPage);
    await host.handleDocumentSocketEvent({
      type: "event",
      kind: "document",
      action: "updated",
      item: {
        id: "page-1",
        title: "自己保存",
        parentId: null,
        teamId: null,
        version: baseTs + 1000,
        updatedAt: new Date(baseTs + 1000).toISOString(),
        actorId: "acc-1",
        clientId: editorClientId(),
      },
    });
    expect(getRemoteChange()).toBeNull();

    host.noteSelfSavedVersion("page-1", baseTs + 2000);
    await host.handleDocumentSocketEvent({
      type: "event",
      kind: "document",
      action: "updated",
      item: {
        id: "page-1",
        title: "自己保存无 clientId",
        parentId: null,
        teamId: null,
        version: baseTs + 2000,
        updatedAt: new Date(baseTs + 2000).toISOString(),
        actorId: "acc-1",
        clientId: null,
      },
    });
    expect(getRemoteChange()).toBeNull();
  });

  it("忽略旧版本或相同版本的通知；非当前打开页面只更新侧栏不弹窗", async () => {
    const { host, getRemoteChange, getNodes } = createMockHost(openPage, [
      { id: "page-1", title: "原始标题", parentId: null, updatedAt: openPage.updatedAt, version: baseTs },
      { id: "page-2", title: "另一篇", parentId: null, updatedAt: openPage.updatedAt, version: baseTs },
    ]);

    await host.handleDocumentSocketEvent({
      type: "event",
      kind: "document",
      action: "updated",
      item: {
        id: "page-1",
        title: "旧版",
        parentId: null,
        teamId: null,
        version: baseTs,
        updatedAt: openPage.updatedAt,
        actorId: "acc-1",
        clientId: null,
      },
    });
    expect(getRemoteChange()).toBeNull();

    await host.handleDocumentSocketEvent({
      type: "event",
      kind: "document",
      action: "updated",
      item: {
        id: "page-2",
        title: "另一篇（已改）",
        parentId: null,
        teamId: null,
        version: baseTs + 3000,
        updatedAt: new Date(baseTs + 3000).toISOString(),
        actorId: "acc-1",
        clientId: null,
      },
    });
    expect(getRemoteChange()).toBeNull();
    expect(getNodes().find((n) => n.id === "page-2")?.title).toBe("另一篇（已改）");
  });

  it("暂不加载后会记住忽略的版本，收到更新版本时再次提醒", async () => {
    const { host, getRemoteChange } = createMockHost(openPage);
    await host.handleDocumentSocketEvent({
      type: "event",
      kind: "document",
      action: "updated",
      item: {
        id: "page-1",
        title: "第二版",
        parentId: null,
        teamId: null,
        version: baseTs + 1000,
        updatedAt: new Date(baseTs + 1000).toISOString(),
        actorId: "acc-1",
        clientId: null,
      },
    });
    expect(getRemoteChange()?.remoteVersion).toBe(baseTs + 1000);

    host.dismissRemoteChange();
    expect(getRemoteChange()).toBeNull();

    // 相同版本不再重复弹
    await host.handleDocumentSocketEvent({
      type: "event",
      kind: "document",
      action: "updated",
      item: {
        id: "page-1",
        title: "第二版",
        parentId: null,
        teamId: null,
        version: baseTs + 1000,
        updatedAt: new Date(baseTs + 1000).toISOString(),
        actorId: "acc-1",
        clientId: null,
      },
    });
    expect(getRemoteChange()).toBeNull();

    // 更新的版本再次弹出
    await host.handleDocumentSocketEvent({
      type: "event",
      kind: "document",
      action: "updated",
      item: {
        id: "page-1",
        title: "第三版",
        parentId: null,
        teamId: null,
        version: baseTs + 2000,
        updatedAt: new Date(baseTs + 2000).toISOString(),
        actorId: "acc-1",
        clientId: null,
      },
    });
    expect(getRemoteChange()?.remoteVersion).toBe(baseTs + 2000);
  });
});

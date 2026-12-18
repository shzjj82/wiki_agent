import type { API } from "@editorjs/editorjs";
import { afterEach, describe, expect, it } from "vitest";
import { LinkInlineTool, completeUrl, linkChoices, type LinkPage } from "@/components/editor/block-editor/tools/LinkInlineTool";
import { t } from "@/i18n";

const api = {
  styles: {
    inlineToolButton: "ce-inline-tool",
    inlineToolButtonActive: "ce-inline-tool--active",
  },
  inlineToolbar: { close() {} },
} as API;

const pages: LinkPage[] = [
  { id: "parent", title: "React 18 源码", parentId: null, updatedAt: "2026-01-01T00:00:00.000Z" },
  { id: "child", title: "版本更新的变化", parentId: "parent", updatedAt: "2026-03-01T00:00:00.000Z" },
  { id: "notes", title: "错题本", parentId: null, updatedAt: "2026-02-01T00:00:00.000Z" },
];

function hostWith(text: string) {
  const host = document.createElement("div");
  host.setAttribute("contenteditable", "true");
  host.textContent = text;
  document.body.append(host);
  return host;
}

function selectAll(host: HTMLElement) {
  const text = host.firstChild;
  if (!(text instanceof Text)) {
    throw new Error("missing text");
  }
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, text.length);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return range;
}

function open(pagesForTool: LinkPage[] = pages) {
  const host = hostWith("选中的文字");
  const tool = new LinkInlineTool({ api, config: { pages: () => pagesForTool } });
  tool.render();
  tool.surround(selectAll(host));
  return { host, tool };
}

afterEach(() => {
  document.body.replaceChildren();
  localStorage.removeItem("editor:recent-pages");
});

describe("link choices", () => {
  it("lists recently visited pages, with the parent title underneath", () => {
    const choice = linkChoices("", pages, ["child", "notes"]);
    expect(choice).toEqual({
      kind: "pages",
      pages: [
        { id: "child", title: "版本更新的变化", parent: "React 18 源码" },
        { id: "notes", title: "错题本", parent: "" },
      ],
    });
  });

  it("falls back to recently updated pages when nothing has been opened", () => {
    const choice = linkChoices("", pages, []);
    expect(choice.kind).toBe("pages");
    if (choice.kind !== "pages") {
      return;
    }
    expect(choice.pages.map((page) => page.id)).toEqual(["child", "notes", "parent"]);
  });

  it("keeps an unfinished URL out of the link until it has a host", () => {
    expect(completeUrl("https://")).toBeNull();
    expect(linkChoices("https://", pages, [])).toEqual({ kind: "url", label: "https://", href: null });
    expect(completeUrl("https://example.com/docs")).toBe("https://example.com/docs");
  });

  it("searches page titles and says when nothing matches", () => {
    expect(linkChoices("错题", pages, []).kind).toBe("pages");
    expect(linkChoices("没有这个页面", pages, [])).toEqual({ kind: "empty" });
  });
});

describe("link panel", () => {
  it("shows the paste field and recently visited pages", () => {
    localStorage.setItem("editor:recent-pages", JSON.stringify(["notes"]));
    open();
    const input = document.querySelector<HTMLInputElement>(".ce-link-input");
    expect(input?.placeholder).toBe(t("blockEditor.linkPlaceholder"));
    expect(document.querySelector(".ce-link-label")?.textContent).toBe(t("blockEditor.linkRecent"));
    expect(document.querySelector(".ce-link-row__title")?.textContent).toBe("错题本");
  });

  it("keeps the link field inside the format toolbar", () => {
    const bar = document.createElement("div");
    bar.className = "ce-inline-toolbar";
    const host = hostWith("选中的文字");
    const tool = new LinkInlineTool({ api, config: { pages: () => pages } });
    const button = tool.render() as HTMLButtonElement;
    bar.append(button);
    document.body.append(bar);
    tool.surround(selectAll(host));
    const panel = document.querySelector(".ce-link-panel");
    expect(panel).toBeTruthy();
    expect(bar.contains(panel)).toBe(true);
  });

  it("asks for a full URL while the address is still incomplete", () => {
    const { host } = open();
    const input = document.querySelector<HTMLInputElement>(".ce-link-input");
    if (!input) {
      throw new Error("missing input");
    }
    input.value = "https://";
    input.dispatchEvent(new Event("input"));
    expect(document.querySelector(".ce-link-row__parent")?.textContent).toBe(t("blockEditor.linkFullUrl"));
    expect(host.querySelector("a")).toBeNull();
  });

  it("wraps the selection when a page or a complete URL is chosen", () => {
    const { host } = open();
    const page = [...document.querySelectorAll<HTMLButtonElement>(".ce-link-row")].find((row) => row.querySelector(".ce-link-row__title")?.textContent === "错题本");
    page?.click();
    const anchor = host.querySelector("a");
    expect(anchor?.getAttribute("data-page-id")).toBe("notes");
    expect(anchor?.textContent).toBe("选中的文字");

    const again = host.querySelector("a")?.firstChild;
    if (!(again instanceof Text)) {
      throw new Error("missing linked text");
    }
    const range = document.createRange();
    range.setStart(again, 0);
    range.setEnd(again, again.length);
    const tool = new LinkInlineTool({ api, config: { pages: () => pages } });
    tool.render();
    tool.surround(range);
    const input = document.querySelector<HTMLInputElement>(".ce-link-input");
    if (!input) {
      throw new Error("missing input");
    }
    input.value = "https://example.com";
    input.dispatchEvent(new Event("input"));
    const url = [...document.querySelectorAll<HTMLButtonElement>(".ce-link-row")].find((row) => row.querySelector(".ce-link-row__title")?.textContent === "https://example.com");
    url?.click();
    const next = host.querySelector("a");
    expect(next?.getAttribute("href")).toBe("https://example.com/");
    expect(next?.getAttribute("data-page-id")).toBeNull();
    expect(next?.getAttribute("target")).toBe("_blank");
  });

  it("removes an existing link and keeps the words", () => {
    const { host } = open();
    const page = [...document.querySelectorAll<HTMLButtonElement>(".ce-link-row")].find((row) => row.querySelector(".ce-link-row__title")?.textContent === "错题本");
    page?.click();
    const linked = host.querySelector("a")?.firstChild;
    if (!(linked instanceof Text)) {
      throw new Error("missing linked text");
    }
    const range = document.createRange();
    range.setStart(linked, 0);
    range.setEnd(linked, linked.length);
    const tool = new LinkInlineTool({ api, config: { pages: () => pages } });
    tool.render();
    tool.surround(range);
    expect(document.querySelector(".ce-link-row--remove")?.textContent).toBe(t("blockEditor.linkRemove"));
    document.querySelector<HTMLButtonElement>(".ce-link-row--remove")?.click();
    expect(host.querySelector("a")).toBeNull();
    expect(host.textContent).toBe("选中的文字");
  });
});

import type { API } from "@editorjs/editorjs";
import { afterEach, describe, expect, it } from "vitest";
import { BoldInlineTool, UnderlineInlineTool } from "@/components/editor/block-editor/tools/MarkInlineTool";

const api = {
  styles: {
    inlineToolButton: "ce-inline-tool",
    inlineToolButtonActive: "ce-inline-tool--active",
  },
} as API;

function select(html: string, selector: string) {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  const text = host.querySelector(selector)?.firstChild;
  if (!(text instanceof Text)) {
    throw new Error("missing text");
  }
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, text.length);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return host;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("built-in formatting", () => {
  it("locks bold inside a heading and does not mark it active", () => {
    select("<h1>标题</h1>", "h1");
    const tool = new BoldInlineTool();
    const item = tool.render() as { isDisabled: boolean; isActive: () => boolean };
    expect(item.isDisabled).toBe(true);
    expect(item.isActive()).toBe(false);
  });

  it("leaves bold available in body text", () => {
    select("<p>正文</p>", "p");
    const tool = new BoldInlineTool();
    const item = tool.render() as { isDisabled: boolean; isActive: () => boolean };
    expect(item.isDisabled).toBe(false);
    expect(item.isActive()).toBe(false);
  });

  it("locks underline inside a link and does not mark it active", () => {
    select("<p><a href=\"https://example.com\">链接</a></p>", "a");
    const tool = new UnderlineInlineTool({ api });
    const button = tool.render() as HTMLButtonElement;
    expect(tool.checkState()).toBe(false);
    expect(button.disabled).toBe(true);
    expect(button.classList.contains("ce-inline-tool--active")).toBe(false);
  });
});

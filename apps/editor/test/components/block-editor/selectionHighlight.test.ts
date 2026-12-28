import { afterEach, describe, expect, it } from "vitest";
import { bindSelectionHighlight, guardHighlightCommand, stripFakeHighlight } from "@/components/editor/block-editor/format/selectionHighlight";

const originalExec = document.execCommand;
const stops: Array<() => void> = [];

function stubExecCommand() {
  document.execCommand = (() => true) as typeof document.execCommand;
}

function mount(html: string) {
  const holder = document.createElement("div");
  holder.className = "notion-editor";
  holder.innerHTML = `
    <div class="codex-editor">
      <div class="codex-editor__redactor">
        <div class="ce-paragraph" contenteditable="true">${html}</div>
      </div>
      <div class="ce-inline-toolbar"></div>
    </div>
  `;
  document.body.append(holder);
  const editable = holder.querySelector<HTMLElement>("[contenteditable='true']");
  if (!editable) {
    throw new Error("missing editor");
  }
  return { holder, editable };
}

function bind(holder: HTMLElement) {
  const stop = bindSelectionHighlight(holder);
  stops.push(stop);
  return () => {
    const index = stops.indexOf(stop);
    if (index >= 0) {
      stops.splice(index, 1);
    }
    stop();
  };
}

function select(node: Node, start: number, end: number) {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return range;
}

function openConvert(holder: HTMLElement) {
  const nested = document.createElement("div");
  nested.className = "ce-popover--nested";
  const input = document.createElement("input");
  nested.append(input);
  holder.querySelector(".ce-inline-toolbar")?.append(nested);
  return { nested, input };
}

async function flushPaint() {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined))));
}

function keptVisible(holder: HTMLElement) {
  const highlighted = CSS.highlights?.get("editor-kept-selection");
  const overlay = holder.querySelector(".editor-selection-overlay");
  return Boolean(highlighted?.size) || Boolean(overlay);
}

afterEach(() => {
  while (stops.length > 0) {
    stops.pop()?.();
  }
  document.body.replaceChildren();
  document.getSelection()?.removeAllRanges();
  if (originalExec) {
    document.execCommand = originalExec;
  } else {
    Reflect.deleteProperty(document, "execCommand");
  }
});

describe("selection highlight", () => {
  it("does not paint the selected text as a background color", () => {
    stubExecCommand();
    const { holder, editable } = mount("一段用来测试");
    bind(holder);
    const text = editable.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    select(text, 0, 4);
    document.execCommand("backColor", false, "#a8d6ff");
    expect(editable.innerHTML).toBe("一段用来测试");
    expect(editable.querySelector("span")).toBeNull();
  });

  it("strips a leftover fake highlight and keeps a real background color", () => {
    const root = document.createElement("div");
    root.innerHTML = '<span style="background-color:#a8d6ff">选中</span><span class="cdx-color" style="background-color:#fbf3db">底色</span>';
    document.body.append(root);
    stripFakeHighlight(root);
    expect(root.innerHTML).toBe('选中<span class="cdx-color" style="background-color:#fbf3db">底色</span>');
  });

  it("removes a fake highlight left after select-all once the selection collapses", async () => {
    stubExecCommand();
    const { holder, editable } = mount("全选这段");
    bind(holder);
    editable.innerHTML = '<span style="background-color:#a8d6ff">全选这段</span><span class="cdx-color" style="background-color:#fbf3db">底色</span>';
    const text = editable.firstChild?.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    select(text, 0, text.length);
    document.dispatchEvent(new Event("selectionchange"));
    document.getSelection()?.removeAllRanges();
    document.dispatchEvent(new Event("selectionchange"));
    await flushPaint();
    expect(editable.innerHTML).toBe('全选这段<span class="cdx-color" style="background-color:#fbf3db">底色</span>');
  });

  it("keeps the selected words visible after the convert menu takes focus", async () => {
    stubExecCommand();
    const word = { x: 8, y: 8, left: 8, top: 8, right: 72, bottom: 28, width: 64, height: 20, toJSON: () => ({}) } as DOMRect;
    const rects = [word] as unknown as DOMRectList;
    const restoreRects = Range.prototype.getClientRects;
    Range.prototype.getClientRects = () => rects;
    const { holder, editable } = mount("一段用来测试");
    bind(holder);
    const text = editable.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    select(text, 0, 4);
    editable.focus();
    const { input } = openConvert(holder);
    document.getSelection()?.removeAllRanges();
    input.focus();
    await flushPaint();
    expect(keptVisible(holder)).toBe(true);
    expect(editable.textContent).toBe("一段用来测试");
    expect(editable.querySelector("[style*='background']")).toBeNull();
    const overlay = holder.querySelector<HTMLElement>(".editor-selection-overlay");
    if (overlay) {
      const host = holder.querySelector(".codex-editor");
      expect(overlay.style.zIndex).toBe("-1");
      expect(host?.firstElementChild).toBe(overlay);
      expect(Boolean(overlay.compareDocumentPosition(editable) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    }
    Range.prototype.getClientRects = restoreRects;
  });

  it("clears the kept selection after the convert menu closes", async () => {
    stubExecCommand();
    const word = { x: 8, y: 8, left: 8, top: 8, right: 72, bottom: 28, width: 64, height: 20, toJSON: () => ({}) } as DOMRect;
    const restoreRects = Range.prototype.getClientRects;
    Range.prototype.getClientRects = () => [word] as unknown as DOMRectList;
    const { holder, editable } = mount("一段用来测试");
    bind(holder);
    const text = editable.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    select(text, 0, 4);
    const { nested, input } = openConvert(holder);
    document.getSelection()?.removeAllRanges();
    input.focus();
    await flushPaint();
    expect(keptVisible(holder)).toBe(true);
    nested.remove();
    await flushPaint();
    expect(keptVisible(holder)).toBe(false);
    expect(holder.querySelector(".editor-selection-overlay")).toBeNull();
    Range.prototype.getClientRects = restoreRects;
  });

  it("keeps the other editor selection when one convert menu closes", async () => {
    stubExecCommand();
    const word = { x: 8, y: 8, left: 8, top: 8, right: 72, bottom: 28, width: 64, height: 20, toJSON: () => ({}) } as DOMRect;
    const restoreRects = Range.prototype.getClientRects;
    Range.prototype.getClientRects = () => [word] as unknown as DOMRectList;
    const first = mount("第一段文字");
    const second = mount("第二段文字");
    bind(first.holder);
    bind(second.holder);
    const firstText = first.editable.firstChild;
    const secondText = second.editable.firstChild;
    if (!(firstText instanceof Text) || !(secondText instanceof Text)) {
      throw new Error("missing text");
    }
    select(secondText, 0, 3);
    const secondMenu = openConvert(second.holder);
    document.getSelection()?.removeAllRanges();
    secondMenu.input.focus();
    await flushPaint();
    expect(keptVisible(second.holder)).toBe(true);
    select(firstText, 0, 3);
    const firstMenu = openConvert(first.holder);
    document.getSelection()?.removeAllRanges();
    firstMenu.input.focus();
    await flushPaint();
    firstMenu.nested.remove();
    document.dispatchEvent(new Event("selectionchange"));
    await flushPaint();
    expect(keptVisible(first.holder)).toBe(false);
    expect(keptVisible(second.holder)).toBe(true);
    Range.prototype.getClientRects = restoreRects;
  });

  it("lets background commands run again after the editor unbinds", () => {
    stubExecCommand();
    const { holder } = mount("hello");
    const stop = bind(holder);
    expect((document.execCommand as { __colorGuard?: boolean }).__colorGuard).toBe(true);
    stop();
    expect((document.execCommand as { __colorGuard?: boolean }).__colorGuard).toBeUndefined();
    guardHighlightCommand();
    expect((document.execCommand as { __colorGuard?: boolean }).__colorGuard).toBe(true);
  });
});

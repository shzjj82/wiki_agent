import type EditorJS from "@editorjs/editorjs";
import { afterEach, describe, expect, it } from "vitest";
import { bindToolbarAnchor, pinSlashBlock } from "@/components/editor/block-editor/toolbar/toolbarPlace";
import { bindSlashMenu, isSlashTrigger } from "@/components/editor/block-editor/toolbar/toolbarSlash";

function editorStub() {
  let opened = 0;
  const editor = {
    toolbar: {
      toggleToolbox() {
        opened += 1;
      },
    },
  } as unknown as EditorJS;
  return { editor, opened: () => opened };
}

function mountEditor(text: string) {
  const holder = document.createElement("div");
  holder.className = "notion-editor";
  holder.innerHTML = `
    <div class="codex-editor">
      <div class="codex-editor__redactor">
        <div class="ce-block">
          <div class="ce-paragraph" contenteditable="true">${text}</div>
        </div>
      </div>
      <div class="ce-toolbar ce-toolbar--opened">
        <div class="ce-toolbar__actions"><button class="ce-toolbar__plus" type="button"></button></div>
      </div>
    </div>
  `;
  document.body.append(holder);
  const editable = holder.querySelector<HTMLElement>("[contenteditable='true']");
  if (!editable) {
    throw new Error("missing editable");
  }
  editable.focus();
  const range = document.createRange();
  range.selectNodeContents(editable);
  range.collapse(false);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return { holder, editable };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("slash trigger", () => {
  it("treats one or more slashes as the shortcut leftover", () => {
    expect(isSlashTrigger("/")).toBe(true);
    expect(isSlashTrigger("//")).toBe(true);
    expect(isSlashTrigger(" / ")).toBe(true);
    expect(isSlashTrigger("/page")).toBe(false);
    expect(isSlashTrigger("")).toBe(false);
  });

  it("does not stack another slash when the block is already the trigger", () => {
    const { holder, editable } = mountEditor("//");
    const { editor, opened } = editorStub();
    const stop = bindSlashMenu(holder, editor);
    const event = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    editable.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(editable.textContent).toBe("/");
    expect(opened()).toBe(1);
    stop();
  });

  it("keeps a single slash after the block menu closes without a choice", async () => {
    const { holder, editable } = mountEditor("/");
    const { editor, opened } = editorStub();
    const stop = bindSlashMenu(holder, editor);
    holder.querySelector(".codex-editor")?.classList.add("codex-editor--toolbox-opened");
    await Promise.resolve();
    holder.querySelector(".codex-editor")?.classList.remove("codex-editor--toolbox-opened");
    await Promise.resolve();
    expect(editable.textContent).toBe("/");
    editable.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }));
    expect(editable.textContent).toBe("/");
    expect(opened()).toBe(1);
    stop();
  });
});

describe("slash from an input method", () => {
  const later = () => new Promise((resolve) => window.setTimeout(resolve, 5));

  function pressSlash(editable: HTMLElement, key: string) {
    const event = new KeyboardEvent("keydown", { key, code: "Slash", keyCode: 229, bubbles: true, cancelable: true });
    editable.dispatchEvent(event);
    return event;
  }

  it.each(["/", "Process"])("keeps one slash and opens the menu when the key is %s", async (key) => {
    const { holder, editable } = mountEditor("");
    const { editor, opened } = editorStub();
    let reachedEditor = 0;
    editable.addEventListener("keydown", () => {
      reachedEditor += 1;
    });
    const stop = bindSlashMenu(holder, editor);
    const event = pressSlash(editable, key);
    expect(event.defaultPrevented).toBe(false);
    expect(reachedEditor).toBe(0);
    editable.textContent = "/";
    editable.dispatchEvent(new InputEvent("input", { bubbles: true }));
    await later();
    expect(editable.textContent).toBe("/");
    expect(opened()).toBe(1);

    pressSlash(editable, key);
    editable.textContent = "//";
    editable.dispatchEvent(new InputEvent("input", { bubbles: true }));
    await later();
    expect(editable.textContent).toBe("/");
    expect(opened()).toBe(2);
    stop();
  });

  it("keeps one slash when the character lands before the key event", async () => {
    const { holder, editable } = mountEditor("");
    const { editor, opened } = editorStub();
    const stop = bindSlashMenu(holder, editor);
    for (const [round, typed] of ["/", "//"].entries()) {
      editable.textContent = typed;
      editable.dispatchEvent(new InputEvent("input", { bubbles: true }));
      pressSlash(editable, "/");
      editable.dispatchEvent(new KeyboardEvent("keyup", { key: "/", code: "Slash", bubbles: true }));
      await later();
      expect(editable.textContent).toBe("/");
      expect(opened()).toBe(round + 1);
    }
    stop();
  });

  it("returns focus to the search box when the menu is already open", () => {
    const { holder, editable } = mountEditor("/");
    const { editor, opened } = editorStub();
    const toolbox = document.createElement("div");
    toolbox.className = "ce-toolbox";
    const search = document.createElement("input");
    search.className = "cdx-search-field__input";
    toolbox.append(search);
    holder.append(toolbox);
    holder.querySelector(".codex-editor")?.classList.add("codex-editor--toolbox-opened");
    const stop = bindSlashMenu(holder, editor);
    editable.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(search);
    expect(opened()).toBe(0);
    stop();
  });

  it("waits for the composition to end and leaves other characters alone", async () => {
    const { holder, editable } = mountEditor("");
    const { editor, opened } = editorStub();
    const stop = bindSlashMenu(holder, editor);
    pressSlash(editable, "/");
    editable.textContent = "/";
    editable.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
    await later();
    expect(opened()).toBe(0);
    editable.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    await later();
    expect(opened()).toBe(1);

    editable.textContent = "";
    pressSlash(editable, "Process");
    editable.textContent = "、";
    editable.dispatchEvent(new InputEvent("input", { bubbles: true }));
    await later();
    expect(editable.textContent).toBe("、");
    expect(opened()).toBe(1);
    stop();
  });

  it("drops a slash typed into the menu search box", () => {
    const { holder } = mountEditor("/");
    const { editor } = editorStub();
    const toolbox = document.createElement("div");
    toolbox.className = "ce-toolbox";
    const search = document.createElement("input");
    toolbox.append(search);
    holder.append(toolbox);
    const stop = bindSlashMenu(holder, editor);
    search.value = "/h1";
    search.dispatchEvent(new InputEvent("input", { bubbles: true }));
    expect(search.value).toBe("h1");
    stop();
  });
});

describe("slash menu position", () => {
  it("keeps the toolbar still while the slash menu is open", async () => {
    const { holder } = mountEditor("/");
    const toolbar = holder.querySelector<HTMLElement>(".ce-toolbar");
    const actions = holder.querySelector<HTMLElement>(".ce-toolbar__actions");
    const block = holder.querySelector<HTMLElement>(".ce-block");
    if (!toolbar || !actions || !block) {
      throw new Error("missing toolbar");
    }
    toolbar.style.top = "40px";
    actions.getBoundingClientRect = () => new DOMRect(0, 40, 26, 26);
    const stop = bindToolbarAnchor(holder);
    pinSlashBlock(holder, block);
    holder.querySelector(".codex-editor")?.classList.add("codex-editor--toolbox-opened");
    await Promise.resolve();
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
    const locked = toolbar.style.top;
    const other = document.createElement("div");
    other.className = "ce-block";
    holder.querySelector(".codex-editor__redactor")?.append(other);
    other.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    toolbar.style.top = "180px";
    holder.querySelector(".codex-editor")?.classList.add("is-probe");
    await Promise.resolve();
    await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)));
    expect(toolbar.style.top).toBe(locked);
    stop();
  });
});

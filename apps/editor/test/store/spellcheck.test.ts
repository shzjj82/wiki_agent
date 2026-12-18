import { afterEach, describe, expect, it, vi } from "vitest";

const SCAN_WAIT = 320;
import { bindSpellcheck, loadSpellchecker, misspelledOffsets, misspelledRanges } from "@/components/editor/block-editor/spell/spellcheck";
import { readSpellcheck, subscribeSpellcheck, writeSpellcheck } from "@/store/spellcheck";

afterEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("单词拼写", () => {
  it("默认关闭，切换后记住", () => {
    expect(readSpellcheck()).toBe(false);
    writeSpellcheck(true);
    expect(readSpellcheck()).toBe(true);
    writeSpellcheck(false);
    expect(readSpellcheck()).toBe(false);
  });

  it("切换时通知正在编辑的页面", () => {
    const seen: boolean[] = [];
    const stop = subscribeSpellcheck((enabled) => seen.push(enabled));
    writeSpellcheck(true);
    writeSpellcheck(false);
    stop();
    writeSpellcheck(true);
    expect(seen).toEqual([true, false]);
  });

  it("work 不是拼错，没打完的 wor 才是", async () => {
    const spell = await loadSpellchecker();
    expect(spell.correct("work")).toBe(true);
    expect(spell.correct("Work")).toBe(true);
    expect(misspelledOffsets("work", spell)).toEqual([]);
    expect(misspelledOffsets("wor", spell)).toEqual([{ start: 0, end: 3 }]);
    expect(misspelledOffsets("work wor", spell)).toEqual([{ start: 5, end: 8 }]);
  });

  it("heloworld 标成拼错，hello 不标", async () => {
    const spell = await loadSpellchecker();
    expect(spell.correct("heloworld")).toBe(false);
    expect(spell.correct("hello")).toBe(true);
    expect(misspelledOffsets("heloworld hello", spell)).toEqual([{ start: 0, end: 9 }]);

    document.body.innerHTML = `
      <div class="notion-editor">
        <div class="codex-editor__redactor">
          <div contenteditable="true">heloworld hello</div>
          <div class="cdx-inline-code">heloworld</div>
          <div class="cdx-code">heloworld</div>
        </div>
      </div>
    `;
    const holder = document.querySelector<HTMLElement>(".notion-editor");
    if (!holder) {
      throw new Error("missing holder");
    }
    const ranges = misspelledRanges(holder, spell);
    expect(ranges.map((range) => range.toString())).toEqual(["heloworld"]);
  });

  it("改成正确拼写后不再标，拆开的文本节点也按整个单词判断", async () => {
    const spell = await loadSpellchecker();
    document.body.innerHTML = `
      <div class="notion-editor">
        <div class="codex-editor__redactor">
          <div contenteditable="true" id="fixed">heloworld</div>
          <div contenteditable="true" id="split"></div>
        </div>
      </div>
    `;
    const fixed = document.querySelector<HTMLElement>("#fixed");
    const split = document.querySelector<HTMLElement>("#split");
    const holder = document.querySelector<HTMLElement>(".notion-editor");
    if (!fixed || !split || !holder) {
      throw new Error("missing editor");
    }
    fixed.textContent = "hello";
    split.append(document.createTextNode("hel"), document.createTextNode("lo"));
    expect(misspelledRanges(holder, spell).map((range) => range.toString())).toEqual([]);

    split.replaceChildren(document.createTextNode("helo"), document.createTextNode("world"));
    expect(misspelledRanges(holder, spell).map((range) => range.toString())).toEqual(["heloworld"]);
  });

  it("删掉错词后不再标，检查本身不改正文", async () => {
    const spell = await loadSpellchecker();
    document.body.innerHTML = `
      <div class="notion-editor">
        <div class="codex-editor__redactor">
          <div contenteditable="true">heloworld</div>
        </div>
      </div>
    `;
    const holder = document.querySelector<HTMLElement>(".notion-editor");
    const editable = holder?.querySelector<HTMLElement>("[contenteditable='true']");
    if (!holder || !editable) {
      throw new Error("missing editor");
    }
    const html = editable.innerHTML;
    expect(misspelledRanges(holder, spell).map((range) => range.toString())).toEqual(["heloworld"]);
    expect(editable.innerHTML).toBe(html);

    editable.textContent = "";
    expect(misspelledRanges(holder, spell)).toEqual([]);
    expect(editable.innerHTML).not.toContain("spell");
  });

  it("WebKit 用覆盖层画波浪线，不写进正文", async () => {
    writeSpellcheck(true);
    const originalUa = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      get: () => "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15",
    });
    document.body.innerHTML = `
      <div class="notion-editor">
        <div class="codex-editor">
          <div class="codex-editor__redactor">
            <div contenteditable="true">heloworld</div>
          </div>
          <div class="ce-inline-toolbar"></div>
        </div>
      </div>
    `;
    const holder = document.querySelector<HTMLElement>(".notion-editor");
    const editable = holder?.querySelector<HTMLElement>("[contenteditable='true']");
    if (!holder || !editable) {
      throw new Error("missing editor");
    }
    const host = holder.querySelector<HTMLElement>(".codex-editor");
    const box = { x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40, toJSON: () => ({}) } as DOMRect;
    const word = { x: 8, y: 8, left: 8, top: 8, right: 88, bottom: 28, width: 80, height: 20, toJSON: () => ({}) } as DOMRect;
    if (host) {
      vi.spyOn(host, "getBoundingClientRect").mockReturnValue(box);
    }
    vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([word] as unknown as DOMRectList);
    const stop = bindSpellcheck(holder);
    await loadSpellchecker();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const overlay = holder.querySelector(".editor-spell-overlay");
    expect(overlay).not.toBeNull();
    expect(overlay?.parentElement).toBe(holder.querySelector(".codex-editor"));
    expect(editable.innerHTML).toBe("heloworld");
    expect(editable.querySelector(".editor-spell-overlay")).toBeNull();
    stop();
    Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => originalUa });
  });

  it("只重算改过的块，另一块的错词还在", async () => {
    writeSpellcheck(true);
    const originalUa = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      get: () => "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15",
    });
    document.body.innerHTML = `
      <div class="notion-editor">
        <div class="codex-editor">
          <div class="codex-editor__redactor">
            <div contenteditable="true" id="kept">heloworld</div>
            <div contenteditable="true" id="edited">heloworld</div>
          </div>
        </div>
      </div>
    `;
    const holder = document.querySelector<HTMLElement>(".notion-editor");
    const edited = document.querySelector<HTMLElement>("#edited");
    if (!holder || !edited) {
      throw new Error("missing editor");
    }
    const word = { x: 8, y: 8, left: 8, top: 8, right: 88, bottom: 28, width: 80, height: 20, toJSON: () => ({}) } as DOMRect;
    vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([word] as unknown as DOMRectList);
    const stop = bindSpellcheck(holder);
    await loadSpellchecker();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(holder.querySelectorAll(".editor-spell-overlay path")).toHaveLength(2);

    edited.textContent = "hello";
    edited.dispatchEvent(new InputEvent("input", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, SCAN_WAIT));
    expect(holder.querySelectorAll(".editor-spell-overlay path")).toHaveLength(1);
    expect(document.querySelector("#kept")?.textContent).toBe("heloworld");
    expect(edited.innerHTML).toBe("hello");
    stop();
    Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => originalUa });
  });

  it("屏幕外的错词先不量位置", async () => {
    writeSpellcheck(true);
    const originalUa = navigator.userAgent;
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      get: () => "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15",
    });
    document.body.innerHTML = `
      <div class="notion-editor">
        <div class="codex-editor">
          <div class="codex-editor__redactor">
            <div contenteditable="true" id="seen">heloworld</div>
            <div contenteditable="true" id="below">heloworld</div>
          </div>
        </div>
      </div>
    `;
    const holder = document.querySelector<HTMLElement>(".notion-editor");
    if (!holder) {
      throw new Error("missing editor");
    }
    const word = { x: 8, y: 8, left: 8, top: 8, right: 88, bottom: 28, width: 80, height: 20, toJSON: () => ({}) } as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rect(this: HTMLElement) {
      if (this.id === "below") {
        return { x: 0, y: 100000, left: 0, top: 100000, right: 80, bottom: 100040, width: 80, height: 40, toJSON: () => ({}) } as DOMRect;
      }
      return { x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40, toJSON: () => ({}) } as DOMRect;
    });
    const measure = vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([word] as unknown as DOMRectList);
    const stop = bindSpellcheck(holder);
    await loadSpellchecker();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(measure).toHaveBeenCalledTimes(1);
    expect(holder.querySelectorAll(".editor-spell-overlay path")).toHaveLength(1);
    stop();
    Object.defineProperty(navigator, "userAgent", { configurable: true, get: () => originalUa });
    vi.restoreAllMocks();
  });
});

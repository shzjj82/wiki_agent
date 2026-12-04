import { afterEach, describe, expect, it } from "vitest";
import { loadSpellchecker, misspelledOffsets, misspelledRanges } from "@/components/block-editor/spellcheck";
import { readSpellcheck, subscribeSpellcheck, writeSpellcheck } from "@/store/spellcheck";

afterEach(() => {
  localStorage.clear();
  document.body.innerHTML = "";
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
});
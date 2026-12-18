import { afterEach, describe, expect, it } from "vitest";
import { resolveStyleKey } from "@/components/editor/block-editor/toolbar/toolbarConvert";

function holderWith(html: string) {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  document.body.append(holder);
  return holder;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("inline style label", () => {
  it("keeps heading 1 while the convert menu is open and the block is no longer focused", () => {
    const holder = holderWith(`
      <div class="ce-inline-toolbar">
        <div class="ce-popover--nested"></div>
      </div>
      <div class="ce-block"><h1 class="ce-header">标题</h1></div>
    `);
    const bar = holder.querySelector<HTMLElement>(".ce-inline-toolbar");
    if (!bar) {
      throw new Error("missing toolbar");
    }
    const heading = holder.querySelector<HTMLElement>(".ce-block");
    heading?.classList.add("ce-block--focused");
    expect(resolveStyleKey(holder, bar)).toBe("H1");

    heading?.classList.remove("ce-block--focused");
    expect(resolveStyleKey(holder, bar)).toBe("H1");
  });

  it("calls a paragraph plain text", () => {
    const holder = holderWith(`
      <div class="ce-inline-toolbar"></div>
      <div class="ce-block ce-block--focused"><div class="ce-paragraph">正文</div></div>
    `);
    const bar = holder.querySelector<HTMLElement>(".ce-inline-toolbar");
    if (!bar) {
      throw new Error("missing toolbar");
    }
    expect(resolveStyleKey(holder, bar)).toBe("T");
  });
});

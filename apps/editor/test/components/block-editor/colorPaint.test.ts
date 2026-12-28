import type { API } from "@editorjs/editorjs";
import { afterEach, describe, expect, it } from "vitest";
import { normalizeColorMarks, TextColorInlineTool } from "@/components/editor/block-editor/tools/FormatInlineTool";
import { clearMarks } from "@/components/editor/block-editor/tools/format/paint";
import { cssColor } from "@/lib/document/inline";
import { t } from "@/i18n";

const api = {
  styles: {
    inlineToolButton: "ce-inline-tool",
    inlineToolButtonActive: "ce-inline-tool--active",
  },
} as API;

const YELLOW = "#fbf3db";
const BLUE = "#e7f3f8";

function editor(html: string) {
  const root = document.createElement("div");
  root.className = "codex-editor";
  const host = document.createElement("div");
  host.setAttribute("contenteditable", "true");
  host.innerHTML = html;
  root.append(host);
  document.body.append(root);
  return host;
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

function visible(node: Node | null | undefined): string {
  return (node?.textContent ?? "").replace(/[\u200b\ufeff]/g, "");
}

function backgroundOf(host: HTMLElement) {
  return [...host.querySelectorAll<HTMLElement>("span.cdx-color")]
    .map((span) => cssColor(span.style.backgroundColor) ?? null)
    .filter((color): color is string => Boolean(color));
}

function paint(host: HTMLElement, range: Range, color = YELLOW) {
  const tool = new TextColorInlineTool({ api });
  const button = tool.render();
  tool.surround(range);
  const swatch = [...document.querySelectorAll<HTMLButtonElement>(".ce-color-swatch--background")].find((node) => node.dataset.value === color);
  if (!swatch) {
    throw new Error(`missing swatch ${color}`);
  }
  swatch.click();
  return { tool, button, swatch, host };
}

const originalExec = document.execCommand;

afterEach(() => {
  document.body.replaceChildren();
  if (originalExec) {
    document.execCommand = originalExec;
  } else {
    Reflect.deleteProperty(document, "execCommand");
  }
});

describe("background color", () => {
  it("shows recently used text colors the next time the panel opens", () => {
    localStorage.removeItem("editor:recent-text-colors");
    const host = editor("hello");
    const text = host.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    const range = select(text, 0, 5);
    const tool = new TextColorInlineTool({ api });
    tool.render();
    tool.surround(range);
    const red = [...document.querySelectorAll<HTMLButtonElement>(".ce-color-swatch--text")].find((node) => node.dataset.value === "#d44c47");
    red?.click();
    document.querySelector(".ce-color-palette")?.remove();
    const again = host.querySelector("span")?.firstChild;
    if (!(again instanceof Text)) {
      throw new Error("missing painted text");
    }
    const next = new TextColorInlineTool({ api });
    next.render();
    next.surround(select(again, 0, 5));
    const recent = [...document.querySelectorAll<HTMLElement>(".ce-color-section")].find((section) => section.querySelector(".ce-color-label")?.textContent === t("blockEditor.colorRecent"));
    const swatch = recent?.querySelector<HTMLButtonElement>(".ce-color-swatch");
    expect(swatch?.dataset.value).toBe("#d44c47");
  });

  it("opens the color panel as a bottom sheet on a phone", () => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = ((query: string) => ({
      matches: query.includes("767"),
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    })) as typeof window.matchMedia;
    try {
      const host = editor("hello");
      const text = host.firstChild;
      if (!(text instanceof Text)) {
        throw new Error("missing text");
      }
      const range = select(text, 0, 5);
      const tool = new TextColorInlineTool({ api });
      tool.render();
      tool.surround(range);
      const palette = document.querySelector(".ce-color-palette");
      expect(palette?.classList.contains("ce-color-palette--sheet")).toBe(true);
      expect(document.querySelector(".ce-color-sheet-overlay")).not.toBeNull();
      expect(document.querySelector(".ce-color-sheet-handle")).not.toBeNull();
    } finally {
      window.matchMedia = original;
    }
  });

  it("paints a plain selection and marks that swatch active", () => {
    const host = editor("hello world");
    const text = host.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    const painted = paint(host, select(text, 0, 5));
    expect(visible(host)).toBe("hello world");
    expect(backgroundOf(host)).toEqual([YELLOW]);
    expect(painted.swatch.classList.contains("is-active")).toBe(true);
    expect(document.querySelector(".ce-color-palette")).not.toBeNull();
    expect(painted.button.classList.contains("ce-inline-tool--active")).toBe(true);
    expect(painted.button.style.backgroundColor).toBe("");
    expect(painted.button.style.getPropertyValue("--mark-color")).toBe("");
    const others = [...document.querySelectorAll<HTMLButtonElement>(".ce-color-swatch--background")].filter((node) => node !== painted.swatch);
    expect(others.some((node) => node.classList.contains("is-active"))).toBe(false);
  });

  it("clears the background from the white prohibit swatch and keeps the text color", () => {
    const host = editor('<span class="cdx-color" style="color:#787774">hello</span>');
    const text = host.querySelector("span")?.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 0, 5));
    const prohibit = document.querySelector<HTMLButtonElement>(".ce-color-swatch--background.is-default");
    prohibit?.click();
    const span = host.querySelector("span.cdx-color");
    expect(visible(host)).toBe("hello");
    expect(cssColor(span instanceof HTMLElement ? span.style.color : null)).toBe("#787774");
    expect(backgroundOf(host)).toEqual([]);
    expect(prohibit?.classList.contains("is-active")).toBe(false);
  });

  it("paints only the selected part of a sentence", () => {
    const host = editor("hello world");
    const text = host.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 6, 11));
    expect(visible(host)).toBe("hello world");
    const colored = host.querySelector("span.cdx-color");
    expect(colored?.textContent).toBe("world");
    expect(cssColor(colored instanceof HTMLElement ? colored.style.backgroundColor : null)).toBe(YELLOW);
  });

  it("does not spread a text color onto plain words when a background is added", () => {
    const host = editor('web3学习<span class="cdx-color" style="color:#787774">笔记</span>');
    const plain = host.firstChild;
    const gray = host.querySelector("span")?.firstChild;
    if (!(plain instanceof Text) || !(gray instanceof Text)) {
      throw new Error("missing text");
    }
    const range = document.createRange();
    range.setStart(plain, 4);
    range.setEnd(gray, gray.length);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    paint(host, range, BLUE);
    expect(visible(host)).toBe("web3学习笔记");
    const backgrounds = [...host.querySelectorAll<HTMLElement>("span.cdx-color")].filter((span) => cssColor(span.style.backgroundColor));
    expect(backgrounds).toHaveLength(1);
    expect(visible(backgrounds[0])).toBe("学习笔记");
    expect(cssColor(backgrounds[0]?.style.color ?? null)).toBeUndefined();
    const notes = [...host.querySelectorAll<HTMLElement>("span.cdx-color")].find((span) => visible(span) === "笔记");
    expect(cssColor(notes?.style.color ?? null)).toBe("#787774");
    expect(cssColor(notes?.style.backgroundColor ?? null)).toBeUndefined();
  });

  it("keeps the style before a cut at the start of the selection and merges the selection into one region", () => {
    const host = editor('<span class="cdx-color" style="color:#787774">学习笔记</span>');
    const text = host.querySelector("span")?.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    const range = select(text, 1, text.length);
    paint(host, range, BLUE);
    expect(visible(host)).toBe("学习笔记");
    const marks = [...host.querySelectorAll<HTMLElement>("span.cdx-color")].filter((span) => visible(span) && !span.querySelector("span.cdx-color"));
    const head = marks.find((span) => visible(span) === "学");
    const body = marks.find((span) => visible(span) === "习笔记");
    expect(cssColor(head?.style.color ?? null)).toBe("#787774");
    expect(cssColor(head?.style.backgroundColor ?? null)).toBeUndefined();
    expect(cssColor(body?.style.color ?? null)).toBe("#787774");
    expect(cssColor(body?.style.backgroundColor ?? null)).toBe(BLUE);
  });

  it("inherits text color when a background is painted across a cut at the start", () => {
    const host = editor('<span class="cdx-color" style="color:#787774">学习笔记</span>尾');
    const text = host.querySelector("span")?.firstChild;
    const tail = host.lastChild;
    if (!(text instanceof Text) || !(tail instanceof Text)) {
      throw new Error("missing text");
    }
    const range = document.createRange();
    range.setStart(text, 1);
    range.setEnd(tail, tail.length);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    paint(host, range, BLUE);
    expect(visible(host)).toBe("学习笔记尾");
    const head = [...host.querySelectorAll<HTMLElement>("span.cdx-color")].find((span) => visible(span) === "学");
    const body = [...host.querySelectorAll<HTMLElement>("span.cdx-color")].find((span) => visible(span) === "习笔记");
    expect(cssColor(head?.style.color ?? null)).toBe("#787774");
    expect(cssColor(head?.style.backgroundColor ?? null)).toBeUndefined();
    expect(cssColor(body?.style.color ?? null)).toBe("#787774");
    const background = body?.parentElement instanceof HTMLElement && cssColor(body.parentElement.style.backgroundColor) ? body.parentElement : body;
    expect(cssColor(background instanceof HTMLElement ? background.style.backgroundColor : null)).toBe(BLUE);
    expect(visible(background)).toBe("习笔记尾");
    expect(cssColor(background instanceof HTMLElement ? background.style.color : null)).toBeUndefined();
  });

  it("keeps the style after a cut at the end of the selection", () => {
    const host = editor('web3<span class="cdx-color" style="color:#787774">学习笔记</span>');
    const plain = host.firstChild;
    const gray = host.querySelector("span")?.firstChild;
    if (!(plain instanceof Text) || !(gray instanceof Text)) {
      throw new Error("missing text");
    }
    const range = document.createRange();
    range.setStart(plain, 0);
    range.setEnd(gray, 2);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    paint(host, range, BLUE);
    expect(visible(host)).toBe("web3学习笔记");
    const study = [...host.querySelectorAll<HTMLElement>("span.cdx-color")].find((span) => visible(span) === "学习");
    const rest = [...host.querySelectorAll<HTMLElement>("span.cdx-color")].find((span) => visible(span) === "笔记");
    const background = study?.parentElement instanceof HTMLElement && cssColor(study.parentElement.style.backgroundColor) ? study.parentElement : study;
    expect(cssColor(study?.style.color ?? null)).toBe("#787774");
    expect(cssColor(background instanceof HTMLElement ? background.style.backgroundColor : null)).toBe(BLUE);
    expect(cssColor(rest?.style.color ?? null)).toBe("#787774");
    expect(cssColor(rest?.style.backgroundColor ?? null)).toBeUndefined();
    expect(visible(background)).toBe("web3学习");
  });

  it("closes the end of a painted region so later typing is outside it", () => {
    const host = editor("hello");
    const text = host.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 0, 5));
    const span = host.querySelector("span.cdx-color");
    expect(visible(span)).toBe("hello");
    expect(span?.nextSibling?.textContent).toBe("\u200b");
  });

  it("joins a background that was split onto each character", () => {
    const host = editor(['学', '习', '笔', '记'].map((char) => `<span class="cdx-color" style="color:#337ea9;background-color:${BLUE}">${char}</span>`).join(""));
    normalizeColorMarks(host);
    const marks = [...host.querySelectorAll("span.cdx-color")];
    expect(marks).toHaveLength(1);
    expect(marks[0]?.textContent).toBe("学习笔记");
    expect(cssColor(marks[0] instanceof HTMLElement ? marks[0].style.backgroundColor : null)).toBe(BLUE);
    expect(cssColor(marks[0] instanceof HTMLElement ? marks[0].style.color : null)).toBe("#337ea9");
  });

  it("paints only the selected letters inside an existing color", () => {
    const host = editor('<span class="cdx-color" style="color:#787774">hello</span>');
    const text = host.querySelector("span")?.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 1, 4));
    expect(visible(host)).toBe("hello");
    const colored = [...host.querySelectorAll<HTMLElement>("span.cdx-color")].find((span) => cssColor(span.style.backgroundColor) === YELLOW);
    expect(colored?.textContent).toBe("ell");
    expect(cssColor(colored?.style.color ?? null)).toBe("#787774");
  });

  it("paints text that sits inside bold", () => {
    const host = editor("<b>world</b>");
    const text = host.querySelector("b")?.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 0, 5));
    const colored = host.querySelector("span.cdx-color");
    expect(colored?.textContent).toBe("world");
    expect(host.querySelector("b")).not.toBeNull();
    expect(cssColor(colored instanceof HTMLElement ? colored.style.backgroundColor : null)).toBe(YELLOW);
  });

  it("keeps the text color when a background is added to an existing mark", () => {
    const host = editor('<span class="cdx-color" style="color:#787774">hello</span>');
    const text = host.querySelector("span")?.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 0, 5));
    const span = host.querySelector("span.cdx-color");
    expect(span?.textContent).toBe("hello");
    expect(cssColor(span instanceof HTMLElement ? span.style.color : null)).toBe("#787774");
    expect(cssColor(span instanceof HTMLElement ? span.style.backgroundColor : null)).toBe(YELLOW);
  });

  it("still applies from the saved range after the live selection collapses", () => {
    const host = editor("hello");
    const text = host.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    const range = select(text, 0, 5);
    const tool = new TextColorInlineTool({ api });
    tool.render();
    tool.surround(range);
    document.getSelection()?.removeAllRanges();
    const swatch = [...document.querySelectorAll<HTMLButtonElement>(".ce-color-swatch--background")].find((node) => node.dataset.value === YELLOW);
    swatch?.click();
    expect(backgroundOf(host)).toEqual([YELLOW]);
    expect(swatch?.classList.contains("is-active")).toBe(true);
  });

  it("drops a leftover selection highlight when marks are normalized or cleared", () => {
    const host = editor('<span style="background-color:#a8d6ff">hello</span><span class="cdx-color" style="background-color:#fbf3db">底色</span>');
    normalizeColorMarks(host);
    expect(host.innerHTML).toBe('hello<span class="cdx-color" style="background-color:#fbf3db">底色</span>');
    host.innerHTML = '<span style="background-color:rgb(168, 214, 255)">hello</span>';
    const text = host.querySelector("span")?.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    clearMarks(select(text, 0, 5));
    expect(host.textContent).toBe("hello");
    expect(host.querySelector("[style*='background']")).toBeNull();
  });

  it("replaces the editor selection highlight instead of leaving it on top", () => {
    const host = editor('<span style="background-color:#a8d6ff">hello</span>');
    const text = host.querySelector("span")?.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 0, 5));
    expect(backgroundOf(host)).toEqual([YELLOW]);
    expect(visible(host)).toBe("hello");
  });

  it("keeps a chosen background when backColor transparent runs afterwards", () => {
    document.execCommand = ((command: string) => {
      if (String(command).toLowerCase() === "backcolor") {
        document.querySelectorAll<HTMLElement>("span.cdx-color").forEach((span) => {
          span.style.backgroundColor = "transparent";
        });
      }
      return true;
    }) as typeof document.execCommand;
    const host = editor("hello");
    const text = host.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 0, 5));
    document.execCommand("backColor", false, "transparent");
    expect(backgroundOf(host)).toEqual([YELLOW]);
  });

  it("shows the applied background as active the next time the palette opens", () => {
    const host = editor("hello");
    const text = host.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 0, 5), BLUE);
    document.querySelector(".ce-color-palette")?.remove();
    const again = host.querySelector("span")?.firstChild;
    if (!(again instanceof Text)) {
      throw new Error("missing painted text");
    }
    const tool = new TextColorInlineTool({ api });
    tool.render();
    tool.surround(select(again, 0, 5));
    const swatch = [...document.querySelectorAll<HTMLButtonElement>(".ce-color-swatch--background")].find((node) => node.dataset.value === BLUE);
    expect(swatch?.classList.contains("is-active")).toBe(true);
  });

  it("does not activate a color when the selection also contains plain text", () => {
    const host = editor('hello <span class="cdx-color" style="color:#d44c47">world</span>');
    const plain = host.firstChild;
    const colored = host.querySelector("span")?.firstChild;
    if (!(plain instanceof Text) || !(colored instanceof Text)) {
      throw new Error("missing text");
    }
    const range = document.createRange();
    range.setStart(plain, 0);
    range.setEnd(colored, 5);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    const tool = new TextColorInlineTool({ api });
    const button = tool.render();
    expect(tool.checkState()).toBe(false);
    expect(button.classList.contains("ce-inline-tool--active")).toBe(false);
    tool.surround(range);
    const textSwatches = [...document.querySelectorAll<HTMLElement>(".ce-color-swatch--text")];
    expect(textSwatches.some((node) => node.classList.contains("is-active"))).toBe(false);
  });

  it("activates the background on the first click when text color is mixed", () => {
    const host = editor('web3<span class="cdx-color" style="color:#d44c47">学习笔记</span>');
    const plain = host.firstChild;
    const colored = host.querySelector("span")?.firstChild;
    if (!(plain instanceof Text) || !(colored instanceof Text)) {
      throw new Error("missing text");
    }
    const range = document.createRange();
    range.setStart(plain, 0);
    range.setEnd(colored, colored.length);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    const tool = new TextColorInlineTool({ api });
    tool.render();
    tool.surround(range);
    expect([...document.querySelectorAll<HTMLElement>(".ce-color-swatch--text")].some((node) => node.classList.contains("is-active"))).toBe(false);
    const swatch = [...document.querySelectorAll<HTMLButtonElement>(".ce-color-swatch--background")].find((node) => node.dataset.value === BLUE);
    swatch?.click();
    expect(swatch?.classList.contains("is-active")).toBe(true);
    expect([...document.querySelectorAll<HTMLElement>(".ce-color-swatch--text")].some((node) => node.classList.contains("is-active"))).toBe(false);
    const notes = [...host.querySelectorAll<HTMLElement>("span.cdx-color")].find((span) => visible(span) === "学习笔记");
    expect(cssColor(notes?.style.color ?? null)).toBe("#d44c47");
    expect(backgroundOf(host)).toEqual([BLUE]);
  });

  it("activates the color when the whole selection has it", () => {
    const host = editor('<span class="cdx-color" style="color:#d44c47">world</span> tail');
    const colored = host.querySelector("span")?.firstChild;
    if (!(colored instanceof Text)) {
      throw new Error("missing text");
    }
    const range = select(colored, 0, 5);
    const tool = new TextColorInlineTool({ api });
    const button = tool.render();
    expect(tool.checkState()).toBe(true);
    expect(button.classList.contains("ce-inline-tool--active")).toBe(true);
    tool.surround(range);
    const swatch = [...document.querySelectorAll<HTMLButtonElement>(".ce-color-swatch--text")].find((node) => node.dataset.value === "#d44c47");
    expect(swatch?.classList.contains("is-active")).toBe(true);
  });

  it("accepts the background colors the browser writes back into the style attribute", () => {
    const keep = TextColorInlineTool.sanitize.span.style as (value: string) => boolean;
    expect(keep("background-color:#fbf3db")).toBe(true);
    expect(keep("background-color: rgb(251, 243, 219)")).toBe(true);
    expect(keep("background-color: rgb(251 243 219)")).toBe(true);
    expect(keep("color:#787774;background-color:#fbf3db")).toBe(true);
    expect(keep("color: rgb(47.0588% 46.6667% 45.4902%)")).toBe(true);
    expect(keep("color: color(srgb 0.4706 0.4667 0.4549)")).toBe(true);
    expect(keep("background-color: transparent")).toBe(false);
    expect(keep("color: rgb(120, 119, 116); position: fixed")).toBe(false);
  });
});

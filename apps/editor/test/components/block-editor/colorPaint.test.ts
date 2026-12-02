import type { API } from "@editorjs/editorjs";
import { afterEach, describe, expect, it } from "vitest";
import { TextColorInlineTool } from "@/components/block-editor/tools/FormatInlineTool";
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
    expect(host.textContent).toBe("hello world");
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
    expect(host.textContent).toBe("hello");
    expect(cssColor(span instanceof HTMLElement ? span.style.color : null)).toBe("#787774");
    expect(backgroundOf(host)).toEqual([]);
    expect(prohibit?.classList.contains("is-active")).toBe(true);
  });

  it("paints only the selected part of a sentence", () => {
    const host = editor("hello world");
    const text = host.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 6, 11));
    expect(host.textContent).toBe("hello world");
    const colored = host.querySelector("span.cdx-color");
    expect(colored?.textContent).toBe("world");
    expect(cssColor(colored instanceof HTMLElement ? colored.style.backgroundColor : null)).toBe(YELLOW);
  });

  it("paints only the selected letters inside an existing color", () => {
    const host = editor('<span class="cdx-color" style="color:#787774">hello</span>');
    const text = host.querySelector("span")?.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 1, 4));
    expect(host.textContent).toBe("hello");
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

  it("replaces the editor selection highlight instead of leaving it on top", () => {
    const host = editor('<span style="background-color:#a8d6ff">hello</span>');
    const text = host.querySelector("span")?.firstChild;
    if (!(text instanceof Text)) {
      throw new Error("missing text");
    }
    paint(host, select(text, 0, 5));
    expect(backgroundOf(host)).toEqual([YELLOW]);
    expect(host.textContent).toBe("hello");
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

  it("accepts the background colors the browser writes back into the style attribute", () => {
    const keep = TextColorInlineTool.sanitize.span.style as (value: string) => boolean;
    expect(keep("background-color:#fbf3db")).toBe(true);
    expect(keep("background-color: rgb(251, 243, 219)")).toBe(true);
    expect(keep("background-color: rgb(251 243 219)")).toBe(true);
    expect(keep("color:#787774;background-color:#fbf3db")).toBe(true);
    expect(keep("background-color: transparent")).toBe(false);
  });
});

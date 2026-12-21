import { describe, expect, it } from "vitest";
import { PALETTE, paintedPlaceholder, slashColorTitle } from "@/components/editor/block-editor/format/palette";

describe("slash color commands", () => {
  it("uses english names only in the english slash list", () => {
    const red = PALETTE.find((item) => item.slug === "red");
    expect(red).toBeTruthy();
    expect(slashColorTitle(red!, "text")).toBe("Red");
    expect(slashColorTitle(red!, "background")).toBe("Red background");
  });

  it("wraps an empty paragraph so later typing keeps the color", () => {
    expect(paintedPlaceholder("text", "#d44c47")).toContain("color:#d44c47");
    expect(paintedPlaceholder("background", null)).toBe("");
  });
});

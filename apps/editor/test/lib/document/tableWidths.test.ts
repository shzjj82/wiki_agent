import { describe, expect, it } from "vitest";
import { documentToMarkdown } from "@/lib/document/toMarkdown";
import { markdownToEditorBlocks } from "@/lib/document/markdown";
import { htmlToBlocks } from "@/lib/document/htmlToBlocks";
import { blocksToToggleHtml } from "@/lib/document/toggleHtml";
import {
  equalWidths,
  fitWidths,
  insertWidth,
  normalizeWidths,
  parseWidthsComment,
  removeWidth,
  resizePair,
  widthsComment,
} from "@/lib/document/tableWidths";

describe("tableWidths", () => {
  it("keeps a dragged pair summing to the original span", () => {
    expect(resizePair([40, 60], 0, 10, 8)).toEqual([50, 50]);
    expect(resizePair([40, 60], 0, 80, 8)[0]).toBeCloseTo(92);
    expect(resizePair([40, 60], 0, -80, 8)[0]).toBeCloseTo(8);
  });

  it("inserts and removes a column without dropping the rest", () => {
    const inserted = insertWidth([30, 70], 1);
    expect(inserted).toHaveLength(3);
    expect(inserted.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100);
    expect(removeWidth(inserted, 1)?.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100);
    expect(fitWidths([20, 80], 3)).toHaveLength(3);
    expect(normalizeWidths([10, -1, 20], 2)).toBeNull();
    expect(equalWidths(4)).toEqual([25, 25, 25, 25]);
  });

  it("round-trips widths through markdown", () => {
    const markdown = documentToMarkdown({
      blocks: [
        {
          type: "table",
          data: {
            withHeadings: true,
            content: [
              ["篇", "主题"],
              ["01", "Fiber"],
            ],
            widths: [30, 70],
          },
        },
      ],
    });
    expect(markdown).toContain(widthsComment([30, 70]));
    expect(parseWidthsComment("<!-- table-widths: 30 70 -->")).toEqual([30, 70]);
    expect(markdownToEditorBlocks(markdown)[0]?.data.widths).toEqual([30, 70]);
  });

  it("round-trips widths through toggle html", () => {
    const html = blocksToToggleHtml([
      {
        type: "table",
        data: {
          withHeadings: true,
          content: [
            ["篇", "主题"],
            ["01", "Fiber"],
          ],
          widths: [25, 75],
        },
      },
    ]);
    expect(html).toContain('style="width:25%"');
    expect(htmlToBlocks(html)[0]?.data.widths).toEqual([25, 75]);
  });
});

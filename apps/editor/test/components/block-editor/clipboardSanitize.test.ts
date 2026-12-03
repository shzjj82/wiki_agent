import { describe, expect, it } from "vitest";
import { sanitizeCopiedHtml, sanitizeCopiedText } from "@/components/block-editor/clipboardSanitize";

describe("clipboardSanitize", () => {
  it("drops zero-width caret marks that Windows turns into a leading space", () => {
    expect(sanitizeCopiedText("\u200b你好")).toBe("你好");
    expect(sanitizeCopiedText("\ufeff标题")).toBe("标题");
    expect(sanitizeCopiedText("色\u200b块")).toBe("色块");
  });

  it("strips placeholder nbsp at the start of a line but keeps real spaces", () => {
    expect(sanitizeCopiedText("\u00a0正文")).toBe("正文");
    expect(sanitizeCopiedText(" 正文")).toBe(" 正文");
    expect(sanitizeCopiedText("一行\n\u00a0二行")).toBe("一行\n二行");
    expect(sanitizeCopiedText("中间\u00a0空格")).toBe("中间 空格");
  });

  it("cleans html fragments without dropping user indentation", () => {
    expect(sanitizeCopiedHtml("<b>\u200b加粗</b>")).toBe("<b>加粗</b>");
    expect(sanitizeCopiedHtml("<p>&nbsp;段落</p>")).toBe("<p>段落</p>");
    expect(sanitizeCopiedHtml("<span> 缩进</span>")).toBe("<span> 缩进</span>");
    expect(sanitizeCopiedHtml("<p>一行</p><p>&nbsp;二行</p>")).toBe("<p>一行</p><p>二行</p>");
  });
});

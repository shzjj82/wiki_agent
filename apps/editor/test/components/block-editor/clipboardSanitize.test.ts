import { describe, expect, it } from "vitest";
import {
  plainTextFromNode,
  sanitizeCopiedHtml,
  sanitizeCopiedText,
} from "@/components/block-editor/clipboardSanitize";

describe("clipboardSanitize", () => {
  it("drops zero-width caret marks that Windows turns into a leading space", () => {
    expect(sanitizeCopiedText("\u200b你好")).toBe("你好");
    expect(sanitizeCopiedText("\ufeff标题")).toBe("标题");
    expect(sanitizeCopiedText("色\u200b块")).toBe("色块");
  });

  it("strips placeholder spaces at the start of a line but keeps real mid-line spaces", () => {
    expect(sanitizeCopiedText("\u00a0正文")).toBe("正文");
    expect(sanitizeCopiedText(" 正文")).toBe("正文");
    expect(sanitizeCopiedText("一行\n\u00a0二行")).toBe("一行\n二行");
    expect(sanitizeCopiedText("一行\n 二行")).toBe("一行\n二行");
    expect(sanitizeCopiedText("中间\u00a0空格")).toBe("中间 空格");
    expect(sanitizeCopiedText("中间 空格")).toBe("中间 空格");
  });

  it("cleans html fragments without dropping user indentation mid-line", () => {
    expect(sanitizeCopiedHtml("<b>\u200b加粗</b>")).toBe("<b>加粗</b>");
    expect(sanitizeCopiedHtml("<p>&nbsp;段落</p>")).toBe("<p>段落</p>");
    expect(sanitizeCopiedHtml("<span> 缩进</span>")).toBe("<span>缩进</span>");
    expect(sanitizeCopiedHtml("<p>一行</p><p>&nbsp;二行</p>")).toBe("<p>一行</p><p>二行</p>");
    expect(sanitizeCopiedHtml('<span class="cdx-color" style="color:red">\u200b</span>正文')).toBe("正文");
    expect(sanitizeCopiedHtml('<span class="cdx-color" style="color:red">红</span>\u200b后')).toBe(
      '<span class="cdx-color" style="color:red">红</span>后',
    );
  });

  it("builds plain text from sanitized DOM so Windows ZWSP→space does not leak", () => {
    const root = document.createElement("div");
    root.innerHTML = '<span class="cdx-color" style="color:red">\u200b</span>标题<p>第二段\u200b末</p>';
    // 模拟 sanitizeNode 后的结果再取纯文本
    const ghostGone = root.innerHTML.replace(/\u200b/g, "");
    root.innerHTML = ghostGone;
    root.querySelectorAll("span.cdx-color").forEach((node) => {
      if (!(node.textContent ?? "").trim()) {
        node.remove();
      }
    });
    expect(plainTextFromNode(root)).toBe("标题\n第二段末");
  });
});

import { afterEach, describe, expect, it } from "vitest";
import { editorI18n, toolLabel } from "@/components/editor/block-editor/editorI18n";
import i18n, { setAppLocale } from "@/i18n";

describe("editorI18n", () => {
  afterEach(async () => {
    await setAppLocale("zh");
  });

  it("maps slash labels from the global chinese locale", async () => {
    await setAppLocale("zh");
    const messages = editorI18n().messages;
    expect(messages.toolNames["Heading 1"]).toBe("一级标题 · H1");
    expect(messages.toolNames["Unordered List"]).toBe("无序列表");
    expect(messages.toolNames["Todo · todo"]).toBe("待办");
    expect(messages.toolNames["Code · code"]).toBe("代码");
    expect(messages.toolNames.Red).toBe(i18n.t("blockEditor.colorRed"));
    expect(messages.toolNames["Red background"]).toBe(i18n.t("blockEditor.colorBackgroundName", { color: i18n.t("blockEditor.colorRed") }));
    expect(toolLabel("Clear formatting")).toBe(i18n.t("editorJs.clearFormatting"));
  });

  it("keeps english toolbox titles from the global english locale", async () => {
    await setAppLocale("en");
    const messages = editorI18n().messages;
    expect(messages.toolNames["Todo · todo"]).toBe("Todo");
    expect(messages.toolNames["Subpage · page"]).toBe("Subpage");
    expect(messages.toolNames["Heading 1"]).toBe("Heading 1");
    expect(messages.ui.popover.Filter).toBe("Filter");
  });
});

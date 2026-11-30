import { describe, expect, it } from "vitest";
import { elixirFromOutline, outlineFromElixir, treeFromOutline } from "@/lib/document/mindmap";

describe("mind map outline", () => {
  it("parses a titled outline into nested children", () => {
    const root = treeFromOutline("产品\n- 设计\n  - 交互\n- 研发");
    expect(root.text).toBe("产品");
    expect(root.children.map((child) => child.text)).toEqual(["设计", "研发"]);
    expect(root.children[0]?.children.map((child) => child.text)).toEqual(["交互"]);
  });

  it("treats the first list item as the center when there is no title line", () => {
    const root = treeFromOutline("- 中心\n  - 分支");
    expect(root.text).toBe("中心");
    expect(root.children.map((child) => child.text)).toEqual(["分支"]);
  });

  it("round-trips through Mind Elixir plaintext", () => {
    const data = elixirFromOutline("主题\n- A\n  - A1\n- B");
    expect(data.nodeData.topic).toBe("主题");
    expect(outlineFromElixir(data)).toContain("- 主题");
    expect(outlineFromElixir(data)).toContain("- A");
    expect(outlineFromElixir(data)).toContain("- A1");
  });
});

import { describe, expect, it } from "vitest";
import { searchDocs } from "@/lib/document/search";

const docs = [
  { id: "title", title: "测试数据", text: "测试数据 只是标题", updatedAt: "3" },
  { id: "body", title: "示例", text: "示例 子页面功能 测试数据", updatedAt: "2" },
  { id: "both", title: "测试说明", text: "正文也有测试", updatedAt: "1" },
];

describe("searchDocs", () => {
  it("separates title hits from content hits", () => {
    const hits = searchDocs(docs, "测试");
    expect(hits.map((hit) => [hit.id, hit.match])).toEqual([
      ["title", "title"],
      ["both", "title"],
      ["body", "content"],
    ]);
    expect(hits[0].snippet).toBeUndefined();
    expect(hits[2].snippet?.match).toBe("测试");
  });
});

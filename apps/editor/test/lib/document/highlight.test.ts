import { describe, expect, it } from "vitest";
import { highlightCode, highlightLines, splitHighlightedLines } from "@/lib/document/highlight";

describe("highlightCode", () => {
  it("highlights jsx, tsx, flow and vue as their own languages", () => {
    expect(highlightCode("const node = <App title={name} />;", "jsx")).toContain("hljs-");
    expect(highlightCode("const node: JSX.Element = <App />;", "tsx")).toContain("hljs-");
    expect(highlightCode("function greet(name: string): string { return name; }", "flow")).toContain("hljs-");
    const vue = highlightCode(
      `<template>\n  <p>{{ title }}</p>\n</template>\n<script setup lang="ts">\nconst title: string = "hi";\n</script>`,
      "vue",
    );
    expect(vue).toContain("hljs-");
    expect(vue).toContain("title");
  });
});

describe("highlightLines", () => {
  it("keeps a block comment highlighted across lines", () => {
    const lines = highlightLines("/* start\nstill comment */\nconst a = 1;", "javascript");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("hljs-comment");
    expect(lines[2]).toContain("hljs-keyword");
  });

  it("reopens spans that cross a newline", () => {
    expect(splitHighlightedLines('<span class="hljs-comment">/*\nstill */</span>')).toEqual([
      '<span class="hljs-comment">/*</span>',
      '<span class="hljs-comment">still */</span>',
    ]);
  });
});

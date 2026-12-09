import { describe, expect, it } from "vitest";
import { formatBytes } from "@/store/usageStore";

describe("用量大小", () => {
  it("按数量级收成好读的单位", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(12 * 1024 * 1024)).toBe("12 MB");
  });
});
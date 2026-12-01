import { afterEach, describe, expect, it } from "vitest";
import { readWidePage, subscribeWidePage, writeWidePage } from "@/store/pageWidth";

afterEach(() => {
  localStorage.clear();
});

describe("宽屏偏好", () => {
  it("默认是窄屏，切换后记住", () => {
    expect(readWidePage()).toBe(false);
    writeWidePage(true);
    expect(readWidePage()).toBe(true);
    writeWidePage(false);
    expect(readWidePage()).toBe(false);
  });

  it("切换时通知正在看的页面", () => {
    const seen: boolean[] = [];
    const stop = subscribeWidePage((wide) => seen.push(wide));
    writeWidePage(true);
    writeWidePage(false);
    stop();
    writeWidePage(true);
    expect(seen).toEqual([true, false]);
  });
});

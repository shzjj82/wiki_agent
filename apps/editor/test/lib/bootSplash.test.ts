import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bootSplashHeading } from "@/lib/bootSplash";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("boot splash", () => {
  it("uses Chinese heading for zh locales", () => {
    expect(bootSplashHeading("zh-CN")).toBe("正在启动");
    expect(bootSplashHeading("zh-Hant")).toBe("正在启动");
    expect(bootSplashHeading("en-US")).toBe("Starting");
  });

  it("keeps desktop and web splash on the same markup", () => {
    const splash = fs.readFileSync(path.join(root, "boot-splash.html"), "utf8");
    const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
    const rust = fs.readFileSync(path.join(root, "src-tauri/src/lib.rs"), "utf8");
    expect(splash).toContain("__BOOT_SPLASH_ICON__");
    expect(splash).toContain("__BOOT_SPLASH_HEADING__");
    expect(splash).toContain('id="track"');
    expect(index).toContain("<!-- boot-splash -->");
    expect(rust).toContain('include_str!("../../boot-splash.html")');
  });
});

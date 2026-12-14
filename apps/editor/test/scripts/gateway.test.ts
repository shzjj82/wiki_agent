import { describe, expect, it } from "vitest";
import {
  resolvePackGateway,
  resolveRuntimeGateway,
  sameSite,
} from "../../scripts/lib/gateway.mjs";

describe("gateway helpers", () => {
  it("treats trailing slash as the same site", () => {
    expect(sameSite("https://wiki.example.com", "https://wiki.example.com/")).toBe(true);
    expect(sameSite("https://api.example.com", "https://wiki.example.com")).toBe(false);
  });

  it("pack gateway ignores empty desktop value and uses default", () => {
    const { gateway, reason } = resolvePackGateway({
      desktopGateway: "",
      publicOrigin: "https://wiki.example.com",
      defaultGateway: "https://api.example.com",
    });
    expect(gateway).toBe("https://api.example.com");
    expect(reason).toBeNull();
  });

  it("pack gateway falls back when desktop equals public origin", () => {
    const { gateway, reason } = resolvePackGateway({
      desktopGateway: "https://wiki.example.com/",
      publicOrigin: "https://wiki.example.com",
      defaultGateway: "https://api.example.com",
    });
    expect(gateway).toBe("https://api.example.com");
    expect(reason).toBe("same-as-public-origin");
  });

  it("pack gateway rejects localhost unless allowed", () => {
    const blocked = resolvePackGateway({
      desktopGateway: "http://127.0.0.1:3000",
      allowLocal: false,
      defaultGateway: "https://api.example.com",
    });
    expect(blocked.gateway).toBe("https://api.example.com");
    expect(blocked.reason).toBe("local");

    const allowed = resolvePackGateway({
      desktopGateway: "http://127.0.0.1:3000",
      allowLocal: true,
      defaultGateway: "https://api.example.com",
    });
    expect(allowed.gateway).toBe("http://127.0.0.1:3000");
  });

  it("runtime gateway prefers env over bake so pm2 can hot-fix", () => {
    const { gateway, usedRuntime } = resolveRuntimeGateway({
      runtimeGateway: "https://api.example.com",
      bakedGateway: "https://wrong.example.com",
      publicOrigin: "https://wiki.example.com",
      defaultGateway: "https://api.example.com",
    });
    expect(gateway).toBe("https://api.example.com");
    expect(usedRuntime).toBe(true);
  });

  it("runtime gateway falls back when env points at the public site", () => {
    const { gateway } = resolveRuntimeGateway({
      runtimeGateway: "https://wiki.example.com",
      bakedGateway: "https://api.example.com",
      publicOrigin: "https://wiki.example.com",
      defaultGateway: "https://api.fallback.com",
    });
    expect(gateway).toBe("https://api.example.com");
  });
});

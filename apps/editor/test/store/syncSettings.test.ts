import { beforeEach, describe, expect, it } from "vitest";
import {
  clearSyncDeferral,
  deferSync,
  isSyncDeferred,
  readSyncSettings,
  rememberSyncReturn,
  takeSyncReturn,
  writeSyncSettings,
} from "@/store/syncSettings";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("sync prompt settings", () => {
  it("asks by default and remembers being switched off", () => {
    expect(readSyncSettings().enabled).toBe(true);
    writeSyncSettings({ enabled: false });
    expect(readSyncSettings().enabled).toBe(false);
  });

  it("defers for one account until the next login", () => {
    deferSync("ada");
    expect(isSyncDeferred("ada")).toBe(true);
    expect(isSyncDeferred("bob")).toBe(false);
    clearSyncDeferral();
    expect(isSyncDeferred("ada")).toBe(false);
  });

  it("hands back the page to return to only once", () => {
    rememberSyncReturn("local-1");
    expect(takeSyncReturn()).toBe("local-1");
    expect(takeSyncReturn()).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyPersistedSession, loadSession, refreshSession, request, subscribeSession, type RemoteSession } from "@/store/remoteStore";
import { onSessionStorage } from "@/store/remoteSession";

const KEY = "editor:remote-session";
const stored = (extra: Partial<RemoteSession> = {}) =>
  JSON.stringify({ token: "old", username: "ada", refreshToken: "r1", expiresAt: Date.now() + 3_600_000, ...extra });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("refreshSession", () => {
  it("keeps the login when the gateway is down", async () => {
    applyPersistedSession(stored());
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>502</html>", { status: 502 })));
    await expect(refreshSession()).rejects.toThrow("502");
    expect(loadSession()?.refreshToken).toBe("r1");
  });

  it("logs out only when the refresh token is rejected", async () => {
    applyPersistedSession(stored());
    vi.stubGlobal("fetch", vi.fn(async () => json(401, { success: false, message: "INVALID" })));
    await expect(refreshSession()).resolves.toBeNull();
    expect(loadSession()).toBeNull();
  });

  it("uses the token another tab saved instead of logging out", async () => {
    applyPersistedSession(stored());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        localStorage.setItem(KEY, stored({ token: "other-tab", refreshToken: "r2" }));
        return json(401, { success: false });
      }),
    );
    expect((await refreshSession())?.token).toBe("other-tab");
    expect(loadSession()?.refreshToken).toBe("r2");
  });
});

describe("request", () => {
  it("refreshes once after a 401 and retries with the new token", async () => {
    applyPersistedSession(stored());
    const tokens: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string, init?: RequestInit) => {
        if (String(input).includes("/auth/refresh")) {
          return json(200, { success: true, data: { token: "new", refreshToken: "r2", expiresIn: 3600 } });
        }
        const token = (init?.headers as Record<string, string>).Authorization;
        tokens.push(token);
        return token === "Bearer new" ? json(200, { success: true, data: 7 }) : json(401, { success: false });
      }),
    );
    await expect(request<number>(loadSession()!, "GET", "/wiki/x")).resolves.toBe(7);
    expect(tokens).toEqual(["Bearer old", "Bearer new"]);
  });

  it("never sends one account's change with another account's token", async () => {
    applyPersistedSession(stored({ username: "bob" }));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const ada: RemoteSession = { baseUrl: "", token: "ada", username: "ada", refreshToken: "x", expiresAt: 1 };
    await expect(request(ada, "PUT", "/wiki/x")).rejects.toThrow("UNAUTHORIZED");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("login changes in other tabs", () => {
  it("follows login, account switch and logout, and ignores a renewed token", () => {
    const seen: (string | null)[] = [];
    const stop = subscribeSession((next) => seen.push(next?.username ?? null));
    onSessionStorage({ key: KEY, oldValue: null, newValue: stored() });
    onSessionStorage({ key: KEY, oldValue: stored(), newValue: stored({ token: "renewed" }) });
    onSessionStorage({ key: KEY, oldValue: stored(), newValue: stored({ username: "bob" }) });
    onSessionStorage({ key: KEY, oldValue: stored(), newValue: null });
    onSessionStorage({ key: "other", oldValue: null, newValue: "x" });
    stop();
    expect(seen).toEqual(["ada", "bob", null]);
  });
});

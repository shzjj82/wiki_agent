import { describe, expect, it } from "vitest";
import { signUpProblem } from "@/lib/credentials";

describe("signUpProblem", () => {
  it("matches the gateway limits", () => {
    expect(signUpProblem("a", "123456")).toBe("app.usernameLength");
    expect(signUpProblem("a".repeat(33), "123456")).toBe("app.usernameLength");
    expect(signUpProblem("小明", "123")).toBe("app.passwordLength");
    expect(signUpProblem("ada", "1".repeat(65))).toBe("app.passwordLength");
    expect(signUpProblem("小明", "123456")).toBeNull();
  });
});

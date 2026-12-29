import { describe, expect, it } from "vitest";
import { passwordVersion, tokenMatchesPassword } from "./session.js";

describe("passwordVersion", () => {
  it("is stable for the same hash and changes when the hash changes", () => {
    expect(passwordVersion("$2a$10$abc")).toBe(passwordVersion("$2a$10$abc"));
    expect(passwordVersion("$2a$10$abc")).not.toBe(passwordVersion("$2a$10$abd"));
    expect(passwordVersion("x")).toHaveLength(16);
  });
});

describe("tokenMatchesPassword", () => {
  it("accepts only the current fingerprint", () => {
    const now = passwordVersion("current-hash");
    expect(tokenMatchesPassword(now, "current-hash")).toBe(true);
    expect(tokenMatchesPassword(now, "new-hash-after-reset")).toBe(false);
  });
  it("refuses a token with no fingerprint", () => {
    expect(tokenMatchesPassword(undefined, "h")).toBe(false);
    expect(tokenMatchesPassword(123, "h")).toBe(false);
  });
});

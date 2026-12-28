import { describe, expect, it } from "vitest";
import { AttemptLimiter } from "./rateLimit.js";

describe("AttemptLimiter", () => {
  it("blocks after the maximum failures and reports a wait", () => {
    const l = new AttemptLimiter(3, 60_000);
    for (let i = 0; i < 3; i++) {
      expect(l.retryAfterSeconds("a", 1000 + i)).toBe(0);
      l.fail("a", 1000 + i);
    }
    expect(l.retryAfterSeconds("a", 2000)).toBeGreaterThan(0);
    expect(l.retryAfterSeconds("a", 2000)).toBeLessThanOrEqual(60);
  });

  it("keeps keys separate", () => {
    const l = new AttemptLimiter(1, 60_000);
    l.fail("a", 0);
    expect(l.retryAfterSeconds("a", 1)).toBeGreaterThan(0);
    expect(l.retryAfterSeconds("b", 1)).toBe(0);
  });

  it("forgets failures after the window", () => {
    const l = new AttemptLimiter(1, 60_000);
    l.fail("a", 0);
    expect(l.retryAfterSeconds("a", 61_000)).toBe(0);
  });

  it("reset clears a key after a good sign-in", () => {
    const l = new AttemptLimiter(1, 60_000);
    l.fail("a", 0);
    l.reset("a");
    expect(l.retryAfterSeconds("a", 1)).toBe(0);
  });
});

describe("AttemptLimiter.forgive", () => {
  it("takes back the latest failure only", () => {
    const l = new AttemptLimiter(2, 60_000);
    l.fail("k", 1000);
    l.fail("k", 1001);
    expect(l.retryAfterSeconds("k", 1002)).toBeGreaterThan(0);
    l.forgive("k");
    expect(l.retryAfterSeconds("k", 1002)).toBe(0);
    l.forgive("missing");
  });
});

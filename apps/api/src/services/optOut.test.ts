import { describe, expect, it } from "vitest";
import { phoneOptedOut } from "./optOut.js";

describe("phoneOptedOut", () => {
  const stopped = new Set(["+254712345678"]);
  it("matches a number on the list", () => {
    expect(phoneOptedOut("+254712345678", stopped)).toBe(true);
  });
  it("lets other numbers through", () => {
    expect(phoneOptedOut("+254700000000", stopped)).toBe(false);
  });
  it("never blocks a missing number", () => {
    expect(phoneOptedOut(null, stopped)).toBe(false);
  });
});

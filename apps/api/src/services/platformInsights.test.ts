import { describe, expect, it } from "vitest";
import { attentionList, monthlyGrowth, type SchoolSnapshot } from "./platformInsights.js";

const now = new Date("2026-12-20T10:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);
const school = (over: Partial<SchoolSnapshot>): SchoolSnapshot => ({
  id: "s",
  name: "Sample School",
  status: "ACTIVE",
  createdAt: daysAgo(60),
  students: 100,
  lastLoginAt: daysAgo(1),
  ...over,
});

describe("attentionList", () => {
  it("leaves healthy schools alone", () => {
    expect(attentionList([school({})], now)).toEqual([]);
  });

  it("flags suspended schools first", () => {
    const list = attentionList(
      [school({ id: "a", name: "Quiet", lastLoginAt: daysAgo(45) }), school({ id: "b", name: "Paused", status: "SUSPENDED" })],
      now,
    );
    expect(list.map((i) => i.schoolId)).toEqual(["b", "a"]);
    expect(list[0].reason).toBe("Suspended");
    expect(list[1].reason).toBe("No sign-in for 45 days");
  });

  it("gives a new school a week before calling it unused", () => {
    expect(attentionList([school({ createdAt: daysAgo(3), lastLoginAt: null, students: 0 })], now)).toEqual([]);
    const late = attentionList([school({ createdAt: daysAgo(10), lastLoginAt: null, students: 0 })], now);
    expect(late).toHaveLength(1);
    expect(late[0].reason).toContain("Nobody has signed in");
  });

  it("flags an active school with no learners", () => {
    const list = attentionList([school({ students: 0 })], now);
    expect(list[0].reason).toBe("No learners added yet");
  });

  it("reports one reason per school", () => {
    const list = attentionList([school({ status: "SUSPENDED", students: 0, lastLoginAt: null })], now);
    expect(list).toHaveLength(1);
  });
});

describe("monthlyGrowth", () => {
  it("counts schools per month, oldest first, with empty months as zero", () => {
    const g = monthlyGrowth(
      [new Date("2026-12-02T00:00:00Z"), new Date("2026-12-15T00:00:00Z"), new Date("2026-10-30T00:00:00Z"), new Date("2025-01-01T00:00:00Z")],
      now,
      6,
    );
    expect(g.map((x) => x.label)).toEqual(["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
    expect(g.map((x) => x.count)).toEqual([0, 0, 0, 1, 0, 2]);
  });
});

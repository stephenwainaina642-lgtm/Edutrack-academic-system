import { describe, expect, it } from "vitest";
import {
  KCSE_DEFAULT_BOUNDARIES,
  CBE_DEFAULT_BOUNDARIES,
  gradeFor,
  percentOf,
  rank,
  roundValue,
  subjectResult,
  summarise,
  validateMark,
  weightedMeanPercent,
} from "./grading.js";

describe("rounding", () => {
  it("rounds half up", () => expect(roundValue(64.5, 0, "HALF_UP")).toBe(65));
  it("rounds half even", () => {
    expect(roundValue(64.5, 0, "HALF_EVEN")).toBe(64);
    expect(roundValue(65.5, 0, "HALF_EVEN")).toBe(66);
  });
  it("floors and ceils", () => {
    expect(roundValue(64.9, 0, "FLOOR")).toBe(64);
    expect(roundValue(64.1, 0, "CEIL")).toBe(65);
  });
  it("supports decimals", () => expect(roundValue(64.456, 2, "HALF_UP")).toBe(64.46));
});

describe("grade boundaries", () => {
  it("maps KCSE boundaries inclusively", () => {
    expect(gradeFor(80, KCSE_DEFAULT_BOUNDARIES)?.grade).toBe("A");
    expect(gradeFor(79, KCSE_DEFAULT_BOUNDARIES)?.grade).toBe("A-");
    expect(gradeFor(0, KCSE_DEFAULT_BOUNDARIES)?.grade).toBe("E");
  });
  it("maps CBE levels", () => {
    expect(gradeFor(75, CBE_DEFAULT_BOUNDARIES)?.grade).toBe("EE");
    expect(gradeFor(30, CBE_DEFAULT_BOUNDARIES)?.grade).toBe("AE");
  });
});

describe("absent, exempt and missing are not zero", () => {
  it("does not count non-present marks", () => {
    for (const status of ["ABSENT", "EXEMPT", "MISSING"] as const) {
      expect(percentOf({ score: null, status, maxMarks: 100 })).toBeNull();
    }
  });
  it("a real zero is counted", () => {
    expect(percentOf({ score: 0, status: "PRESENT", maxMarks: 100 })).toBe(0);
  });
  it("excludes them from the weighted mean", () => {
    const mean = weightedMeanPercent([
      { score: 80, status: "PRESENT", maxMarks: 100 },
      { score: null, status: "ABSENT", maxMarks: 100 },
      { score: 60, status: "PRESENT", maxMarks: 100 },
    ]);
    expect(mean).toBe(70);
  });
});

describe("validation", () => {
  it("requires score for PRESENT", () =>
    expect(validateMark({ score: null, status: "PRESENT", maxMarks: 100 }).ok).toBe(false));
  it("rejects scores above max", () =>
    expect(validateMark({ score: 101, status: "PRESENT", maxMarks: 100 }).ok).toBe(false));
  it("rejects negative scores", () =>
    expect(validateMark({ score: -1, status: "PRESENT", maxMarks: 100 }).ok).toBe(false));
  it("rejects a score on ABSENT", () =>
    expect(validateMark({ score: 10, status: "ABSENT", maxMarks: 100 }).ok).toBe(false));
  it("accepts ABSENT with no score", () =>
    expect(validateMark({ score: null, status: "ABSENT", maxMarks: 100 }).ok).toBe(true));
});

describe("subject result", () => {
  it("grades a 68/100 as B", () => {
    const r = subjectResult({ score: 68, status: "PRESENT", maxMarks: 100 }, KCSE_DEFAULT_BOUNDARIES, 0, "HALF_UP");
    expect(r.grade).toBe("B");
    expect(r.points).toBe(9);
  });
  it("scales to max marks", () => {
    const r = subjectResult({ score: 40, status: "PRESENT", maxMarks: 50 }, KCSE_DEFAULT_BOUNDARIES, 0, "HALF_UP");
    expect(r.percent).toBe(80);
    expect(r.grade).toBe("A");
  });
});

describe("ranking", () => {
  const items = [
    { id: "a", value: 90 },
    { id: "b", value: 80 },
    { id: "c", value: 80 },
    { id: "d", value: 70 },
    { id: "e", value: null },
  ];
  it("competition ranking skips after ties", () => {
    const r = rank(items, "COMPETITION");
    expect([r.get("a"), r.get("b"), r.get("c"), r.get("d"), r.get("e")]).toEqual([1, 2, 2, 4, null]);
  });
  it("dense ranking does not skip", () => {
    const r = rank(items, "DENSE");
    expect([r.get("a"), r.get("b"), r.get("c"), r.get("d")]).toEqual([1, 2, 2, 3]);
  });
  it("NONE policy produces no ranks (CBC)", () => {
    const r = rank(items, "NONE");
    expect([...r.values()].every((v) => v === null)).toBe(true);
  });
});

describe("summary", () => {
  it("computes mean, range and pass rate", () => {
    const s = summarise([80, 60, 40, null]);
    expect(s.count).toBe(3);
    expect(s.mean).toBe(60);
    expect(s.highest).toBe(80);
    expect(s.lowest).toBe(40);
    expect(s.passRate).toBeCloseTo(2 / 3);
  });
  it("handles empty input", () => expect(summarise([null]).mean).toBeNull());
});

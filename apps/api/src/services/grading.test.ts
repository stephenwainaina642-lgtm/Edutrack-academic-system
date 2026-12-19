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
 weightedAverage } from "./grading.js";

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

import { combineComponents, parseComponentDefs } from "./grading.js";

describe("papers and CATs", () => {
  const defs = [
    { name: "Paper 1", max: 80, weight: 50 },
    { name: "CAT", max: 30, weight: 50 },
  ];
  const present = (name: string, score: number) => ({ name, score, status: "PRESENT" as const });

  it("combines weighted components onto the subject maximum", () => {
    // 60/80 = 75%, 24/30 = 80%, equal weights -> 77.5%
    const r = combineComponents(defs, [present("Paper 1", 60), present("CAT", 24)], 100);
    expect(r).toEqual({ status: "PRESENT", score: 77.5 });
  });
  it("scales to a subject maximum other than 100", () => {
    expect(combineComponents(defs, [present("Paper 1", 80), present("CAT", 30)], 50).score).toBe(50);
  });
  it("respects unequal weights", () => {
    const d = [
      { name: "P1", max: 100, weight: 70 },
      { name: "CAT", max: 100, weight: 30 },
    ];
    expect(combineComponents(d, [present("P1", 80), present("CAT", 40)], 100).score).toBe(68);
  });
  it("keeps the subject not entered until every component is entered", () => {
    const r = combineComponents(defs, [present("Paper 1", 60)], 100);
    expect(r).toEqual({ status: "MISSING", score: null });
  });
  it("marks the subject absent when every component is absent", () => {
    const r = combineComponents(defs, [{ name: "Paper 1", score: null, status: "ABSENT" }, { name: "CAT", score: null, status: "ABSENT" }], 100);
    expect(r).toEqual({ status: "ABSENT", score: null });
  });
  it("rejects a mix of absent and present rather than guessing zero", () => {
    const r = combineComponents(defs, [present("Paper 1", 60), { name: "CAT", score: null, status: "ABSENT" }], 100);
    expect(r.error).toMatch(/Enter 0/);
  });
  it("accepts an explicit zero as a real score", () => {
    expect(combineComponents(defs, [present("Paper 1", 0), present("CAT", 0)], 100).score).toBe(0);
  });
  it("rejects a component above its own maximum", () => {
    expect(combineComponents(defs, [present("Paper 1", 81), present("CAT", 10)], 100).error).toMatch(/Paper 1/);
  });
  it("rejects unknown component names", () => {
    expect(combineComponents(defs, [present("Practical", 5)], 100).error).toMatch(/Unknown/);
  });
  it("parses stored definitions and drops malformed ones", () => {
    expect(parseComponentDefs([{ name: "A", max: 10, weight: 1 }, { name: "B", max: -1, weight: 1 }, "x", null])).toEqual([
      { name: "A", max: 10, weight: 1 },
    ]);
    expect(parseComponentDefs(null)).toEqual([]);
  });
});

import { scoreStudentExam } from "./grading.js";

describe("scoreStudentExam", () => {
  const scale = { boundaries: KCSE_DEFAULT_BOUNDARIES, decimals: 0, rounding: "HALF_UP" as const };
  const m = (subject: string, score: number | null, status: "PRESENT" | "ABSENT" | "EXEMPT" | "MISSING" = "PRESENT") => ({
    subject,
    code: subject.slice(0, 3),
    score,
    status,
    maxMarks: 100,
    weight: 1,
  });
  it("grades subjects and computes mean, grade and points", () => {
    const r = scoreStudentExam([m("Maths", 80), m("English", 60), m("Biology", null, "EXEMPT")], scale);
    expect(r.meanPercent).toBe(70);
    expect(r.meanGrade).toBe("B+");
    expect(r.totalPoints).toBe(12 + 8);
    expect(r.subjects[2].grade).toBeNull();
  });
  it("returns no mean when nothing counts", () => {
    const r = scoreStudentExam([m("Maths", null, "ABSENT")], scale);
    expect(r.meanPercent).toBeNull();
    expect(r.meanGrade).toBeNull();
  });
});

describe("weightedAverage", () => {
  it("weights values", () => {
    expect(weightedAverage([{ value: 60, weight: 30 }, { value: 80, weight: 70 }])).toBeCloseTo(74);
  });
  it("re-spreads the weight of a missing value over the rest", () => {
    expect(weightedAverage([{ value: null, weight: 30 }, { value: 80, weight: 70 }])).toBe(80);
  });
  it("returns null, not zero, when nothing was sat", () => {
    expect(weightedAverage([{ value: null, weight: 1 }])).toBeNull();
    expect(weightedAverage([])).toBeNull();
  });
  it("counts a real zero as a zero", () => {
    expect(weightedAverage([{ value: 0, weight: 50 }, { value: 100, weight: 50 }])).toBe(50);
  });
  it("ignores non-positive weights", () => {
    expect(weightedAverage([{ value: 10, weight: 0 }, { value: 90, weight: 1 }])).toBe(90);
  });
});

import { CBE_8_LEVEL_BOUNDARIES, levelScore, representativePercent } from "./grading.js";

describe("level entry", () => {
  it("uses the middle of each band", () => {
    expect(representativePercent(CBE_DEFAULT_BOUNDARIES, "EE")).toBe(87.5);
    expect(representativePercent(CBE_DEFAULT_BOUNDARIES, "ME")).toBe(62);
    expect(representativePercent(CBE_DEFAULT_BOUNDARIES, "AE")).toBe(37);
    expect(representativePercent(CBE_DEFAULT_BOUNDARIES, "BE")).toBe(12);
  });

  it("returns null for a level that is not on the scale", () => {
    expect(representativePercent(CBE_DEFAULT_BOUNDARIES, "XX")).toBeNull();
    expect(levelScore(CBE_DEFAULT_BOUNDARIES, "XX", 100)).toBeNull();
  });

  it("always grades back to the level that was chosen, whatever the maximum mark", () => {
    for (const scale of [CBE_DEFAULT_BOUNDARIES, CBE_8_LEVEL_BOUNDARIES]) {
      for (const b of scale) {
        for (const max of [3, 4, 5, 10, 20, 25, 30, 40, 50, 60, 80, 100]) {
          const score = levelScore(scale, b.grade, max)!;
          expect(score).toBeGreaterThanOrEqual(0);
          expect(score).toBeLessThanOrEqual(max);
          expect(gradeFor((score / max) * 100, scale)?.grade).toBe(b.grade);
        }
      }
    }
  });

  it("keeps the 8-level scale in descending, gap-free order", () => {
    const mins = CBE_8_LEVEL_BOUNDARIES.map((b) => b.minPercent);
    expect([...mins].sort((a, b) => b - a)).toEqual(mins);
    expect(mins.at(-1)).toBe(0);
  });
});

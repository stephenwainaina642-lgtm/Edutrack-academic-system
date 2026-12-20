import { describe, expect, it } from "vitest";
import { distribution, percentDone, rankByMean, rollup, weightedMean } from "./dashboardStats.js";

describe("rollup", () => {
  it("averages each group and gives the pass rate, ignoring learners with no mark", () => {
    const r = rollup(
      [
        { key: "Grade 4 A", percent: 80 },
        { key: "Grade 4 A", percent: 40 },
        { key: "Grade 4 A", percent: null },
        { key: "Grade 4 B", percent: 50 },
      ],
      50,
    );
    const a = r.find((x) => x.label === "Grade 4 A")!;
    expect(a).toMatchObject({ learners: 2, mean: 60, passRate: 50 });
    expect(r.find((x) => x.label === "Grade 4 B")).toMatchObject({ learners: 1, mean: 50, passRate: 100 });
  });
  it("keeps a group with no marks but shows no mean for it", () => {
    expect(rollup([{ key: "X", percent: null }], 50)).toEqual([{ label: "X", learners: 0, mean: null, passRate: null }]);
  });
  it("counts a real zero as a mark", () => {
    expect(rollup([{ key: "X", percent: 0 }, { key: "X", percent: 100 }], 50)[0]).toMatchObject({ learners: 2, mean: 50 });
  });
});

describe("weightedMean", () => {
  it("weights each mean by the learners behind it", () => {
    expect(weightedMean([{ mean: 80, n: 10 }, { mean: 50, n: 30 }])).toBe(57.5);
  });
  it("skips exams with no marks and returns null when none have any", () => {
    expect(weightedMean([{ mean: null, n: 0 }, { mean: 60, n: 5 }])).toBe(60);
    expect(weightedMean([{ mean: null, n: 0 }])).toBeNull();
    expect(weightedMean([])).toBeNull();
  });
});

describe("distribution", () => {
  it("follows the scale order and appends unknown grades", () => {
    const d = distribution(["ME1", "EE1", "ME1", null, "XX"], ["EE1", "EE2", "ME1"]);
    expect(d).toEqual([
      { grade: "EE1", count: 1 },
      { grade: "ME1", count: 2 },
      { grade: "XX", count: 1 },
    ]);
  });
});

describe("percentDone / rankByMean", () => {
  it("rounds and handles no work", () => {
    expect(percentDone(1, 3)).toBe(33);
    expect(percentDone(0, 0)).toBeNull();
  });
  it("puts subjects without marks last", () => {
    const r = rankByMean([{ n: "a", mean: null }, { n: "b", mean: 40 }, { n: "c", mean: 70 }]);
    expect(r.map((x) => x.n)).toEqual(["c", "b", "a"]);
  });
});

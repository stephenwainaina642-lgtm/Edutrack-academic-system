import { describe, expect, it } from "vitest";
import { analyseClass, genderGroup, type AnalysisRow } from "./analysis.js";
import { CBE_8_LEVEL_BOUNDARIES, gradeFor } from "./grading.js";

const B = CBE_8_LEVEL_BOUNDARIES;

function learner(id: string, gender: string | null, math: number | null, eng: number | null): AnalysisRow {
  const present = [math, eng].filter((x): x is number => x !== null);
  const m = present.length ? present.reduce((a, b) => a + b, 0) / present.length : null;
  return {
    studentId: id,
    gender,
    meanPercent: m,
    meanGrade: m === null ? null : (gradeFor(m, B)?.grade ?? null),
    subjects: [
      { subject: "Mathematics", code: "MAT", percent: math },
      { subject: "English", code: "ENG", percent: eng },
    ],
  };
}

describe("genderGroup", () => {
  it("reads the ways schools write gender, and keeps unknowns apart", () => {
    expect(genderGroup("F")).toBe("Female");
    expect(genderGroup("female")).toBe("Female");
    expect(genderGroup("Male")).toBe("Male");
    expect(genderGroup("m")).toBe("Male");
    expect(genderGroup(null)).toBe("Not stated");
    expect(genderGroup("")).toBe("Not stated");
    expect(genderGroup("x")).toBe("Not stated");
  });
});

describe("analyseClass", () => {
  const rows = [
    learner("a", "F", 80, 90),
    learner("b", "F", 60, 70),
    learner("c", "M", 40, 50),
    learner("d", "M", 20, 30),
  ];
  const a = analyseClass(rows, B);

  it("finds the class mean and level", () => {
    expect(a.learners).toBe(4);
    expect(a.classMean).toBeCloseTo(55, 5);
    expect(a.classLevel).toBe("ME2");
  });

  it("ranks subjects by class mean, best first, with positions", () => {
    expect(a.subjectRanking.map((s) => s.subject)).toEqual(["English", "Mathematics"]);
    expect(a.subjectRanking.map((s) => s.position)).toEqual([1, 2]);
    expect(a.subjectRanking[0].mean).toBeCloseTo(60, 5);
    expect(a.subjectRanking[1].mean).toBeCloseTo(50, 5);
    expect(a.subjectRanking[0].level).toBe("ME1");
  });

  it("gives tied subjects the same position", () => {
    const tied = analyseClass([learner("a", "F", 50, 50), learner("b", "M", 50, 50)], B);
    expect(tied.subjectRanking.map((s) => s.position)).toEqual([1, 1]);
  });

  it("compares each gender with the class average", () => {
    const f = a.genderOverall.find((g) => g.group === "Female")!;
    const m = a.genderOverall.find((g) => g.group === "Male")!;
    const c = a.genderOverall.find((g) => g.group === "Class (overall)")!;
    expect(f.learners).toBe(2);
    expect(f.mean).toBeCloseTo(75, 5);
    expect(f.difference).toBeCloseTo(20, 5);
    expect(m.mean).toBeCloseTo(35, 5);
    expect(m.difference).toBeCloseTo(-20, 5);
    expect(c.difference).toBe(0);
    expect(f.level).toBe("EE2");
  });

  it("splits every subject by gender in ranked order", () => {
    expect(a.genderBySubject.map((s) => s.subject)).toEqual(["English", "Mathematics"]);
    const eng = a.genderBySubject[0];
    expect(eng.female).toBeCloseTo(80, 5);
    expect(eng.male).toBeCloseTo(40, 5);
    expect(eng.femaleDifference).toBeCloseTo(20, 5);
    expect(eng.maleDifference).toBeCloseTo(-20, 5);
  });

  it("counts learners at each level by gender and class", () => {
    expect(a.levelOrder).toEqual(["EE1", "EE2", "ME1", "ME2", "AE1", "AE2", "BE1", "BE2"]);
    const f = a.distribution.find((d) => d.group === "Female")!;
    const cls = a.distribution.find((d) => d.group === "Class")!;
    expect(f.total).toBe(2);
    expect(cls.total).toBe(4);
    expect(Object.values(cls.counts).reduce((x, y) => x + y, 0)).toBe(4);
    expect(Object.values(cls.percents).reduce((x, y) => x + y, 0)).toBeCloseTo(1, 5);
  });
});

describe("analyseClass with gaps in the data", () => {
  it("never lets an absent learner pull a subject or a group down", () => {
    const rows = [learner("a", "F", 80, 80), learner("b", "F", null, 60), learner("c", "M", 40, 40)];
    const a = analyseClass(rows, B);
    const math = a.subjectRanking.find((s) => s.code === "MAT")!;
    expect(math.mean).toBeCloseTo(60, 5);
    expect(math.counted).toBe(2);
    const f = a.genderBySubject.find((s) => s.code === "MAT")!;
    expect(f.female).toBeCloseTo(80, 5);
  });

  it("reports learners with no result and leaves them out of the distribution", () => {
    const rows = [learner("a", "F", 70, 70), learner("b", "M", null, null)];
    const a = analyseClass(rows, B);
    expect(a.withoutResult).toBe(1);
    expect(a.distribution.find((d) => d.group === "Class")!.total).toBe(1);
    expect(a.learners).toBe(2);
  });

  it("keeps learners with no gender recorded in their own group", () => {
    const a = analyseClass([learner("a", "F", 60, 60), learner("b", null, 40, 40)], B);
    expect(a.genderOverall.map((g) => g.group)).toEqual(["Female", "Not stated", "Class (overall)"]);
  });

  it("handles an empty class", () => {
    const a = analyseClass([], B);
    expect(a.classMean).toBeNull();
    expect(a.subjectRanking).toEqual([]);
    expect(a.genderOverall).toEqual([{ group: "Class (overall)", learners: 0, mean: null, difference: null, level: null }]);
  });
});

import { describe, expect, it } from "vitest";
import { planExams, type LevelOffer, type PlannedSubject } from "./examPlan.js";

const sub = (id: string, maxMarks = 100): PlannedSubject => ({ subjectId: id, maxMarks, weight: 1 });
const level = (id: string, offered: string[]): LevelOffer => ({ id, name: id.toUpperCase(), offered: new Set(offered) });

describe("planExams", () => {
  it("makes one school-wide exam when no class is chosen", () => {
    const r = planExams([], [sub("eng"), sub("mat")]);
    expect(r.problems).toEqual([]);
    expect(r.plans).toHaveLength(1);
    expect(r.plans[0].classLevelId).toBeNull();
    expect(r.plans[0].subjects).toHaveLength(2);
  });

  it("makes one exam per class with the same subjects and maximums", () => {
    const r = planExams([level("g4", ["eng", "mat"]), level("g5", ["eng", "mat"])], [sub("eng", 60), sub("mat", 60)]);
    expect(r.plans.map((p) => p.classLevelId)).toEqual(["g4", "g5"]);
    expect(r.plans.every((p) => p.subjects.every((s) => s.maxMarks === 60))).toBe(true);
  });

  it("leaves out learning areas a class does not offer and says which", () => {
    const r = planExams([level("g1", ["eng", "mat"]), level("g7", ["eng", "mat", "ins"])], [sub("eng"), sub("mat"), sub("ins")]);
    expect(r.plans[0].subjects.map((s) => s.subjectId)).toEqual(["eng", "mat"]);
    expect(r.plans[0].dropped).toEqual(["ins"]);
    expect(r.plans[1].dropped).toEqual([]);
  });

  it("treats a class with no learning-area list as unrestricted", () => {
    const r = planExams([level("f1", [])], [sub("eng"), sub("bio")]);
    expect(r.plans[0].subjects).toHaveLength(2);
  });

  it("reports a class that offers none of the chosen areas and still plans the others", () => {
    const r = planExams([level("pp1", ["lan"]), level("g8", ["eng"])], [sub("eng")]);
    expect(r.plans.map((p) => p.classLevelId)).toEqual(["g8"]);
    expect(r.problems).toEqual(["PP1 does not offer any of the chosen learning areas"]);
  });
});

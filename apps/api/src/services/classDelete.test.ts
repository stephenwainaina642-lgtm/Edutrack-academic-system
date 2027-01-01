import { describe, expect, it } from "vitest";
import { classDeleteBlocker } from "./classDelete.js";

describe("classDeleteBlocker", () => {
  it("allows an empty class", () => {
    expect(classDeleteBlocker("Form 1", { learners: 0, exams: 0, feeItems: 0 })).toBeNull();
  });

  it("blocks a class that still has learners and says what to do", () => {
    const m = classDeleteBlocker("Form 1", { learners: 1, exams: 0, feeItems: 0 })!;
    expect(m).toContain("1 learner");
    expect(m).not.toContain("1 learners");
    expect(m).toContain("move the learners");
  });

  it("lists every blocker together, with plurals", () => {
    const m = classDeleteBlocker("Grade 7", { learners: 40, exams: 2, feeItems: 3 })!;
    expect(m).toContain("40 learners");
    expect(m).toContain("2 examinations");
    expect(m).toContain("3 fee items");
    expect(m).toContain("remove its fee items");
  });

  it("blocks on exams alone", () => {
    expect(classDeleteBlocker("Form 2", { learners: 0, exams: 1, feeItems: 0 })).toContain("1 examination");
  });
});

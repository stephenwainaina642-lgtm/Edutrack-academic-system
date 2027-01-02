import { describe, expect, it } from "vitest";
import { CBC_LABELS, KCSE_LABELS, labelsForPhase, levelChoices, nextRow, prettyDate, subjectChoices } from "./teaching";
import type { TeachingOptions } from "./types";

const opts = (pairs: TeachingOptions["pairs"]): TeachingOptions => ({
  subjects: [{ id: "m", name: "Mathematics", code: "121" }, { id: "e", name: "English", code: "101" }],
  classLevels: [{ id: "g7", name: "Grade 7", phase: "JUNIOR_SCHOOL" }, { id: "g8", name: "Grade 8", phase: "JUNIOR_SCHOOL" }],
  terms: [],
  pairs,
  readsAll: false,
});

describe("labels", () => {
  it("uses 8-4-4 wording only for secondary classes", () => {
    expect(labelsForPhase("SECONDARY_844")).toBe(KCSE_LABELS);
    expect(labelsForPhase("JUNIOR_SCHOOL")).toBe(CBC_LABELS);
    expect(labelsForPhase("LOWER_PRIMARY")).toBe(CBC_LABELS);
    expect(labelsForPhase(undefined)).toBe(CBC_LABELS);
  });
});

describe("adding a line to a scheme", () => {
  it("starts at week 1 lesson 1, then counts lessons, then rolls to the next week after ten", () => {
    expect(nextRow([])).toMatchObject({ week: 1, lesson: 1 });
    const a = nextRow([{ ...nextRow([]) }]);
    expect(a).toMatchObject({ week: 1, lesson: 2 });
    expect(nextRow([{ ...nextRow([]), week: 3, lesson: 10 }])).toMatchObject({ week: 4, lesson: 1 });
    expect(nextRow([{ ...nextRow([]), week: 20, lesson: 10 }])).toMatchObject({ week: 20, lesson: 1 });
  });
});

describe("choices for a teacher", () => {
  it("shows everything when there is no restriction", () => {
    expect(subjectChoices(opts(null)).length).toBe(2);
    expect(levelChoices(opts(null), "m").length).toBe(2);
  });

  it("limits a teacher to assigned subjects and the classes for that subject", () => {
    const o = opts([{ subjectId: "m", classLevelId: "g7" }]);
    expect(subjectChoices(o).map((s) => s.id)).toEqual(["m"]);
    expect(levelChoices(o, "m").map((l) => l.id)).toEqual(["g7"]);
    expect(levelChoices(o, "e")).toEqual([]);
  });

  it("shows nothing to a teacher with no assignments", () => {
    expect(subjectChoices(opts([]))).toEqual([]);
  });
});

describe("dates", () => {
  it("writes a plain date out in full and tolerates blanks", () => {
    expect(prettyDate("2027-01-12")).toBe("12 January 2027");
    expect(prettyDate(null)).toBe("");
    expect(prettyDate("garbage")).toBe("");
  });
});

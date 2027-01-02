import { describe, expect, it } from "vitest";
import {
  EMPTY_LESSON,
  MAX_SCHEME_ROWS,
  lessonFromSchemeRow,
  pairAllowed,
  pairsFromAssignments,
  parseContent,
  parseRows,
  pickRows,
  schemeRowsSchema,
  sortRows,
} from "./teachingDocs.js";

const row = (week: number, lesson: number, extra: Record<string, string> = {}) => ({
  week, lesson, strand: "", subStrand: "", outcomes: "", inquiry: "", experiences: "", resources: "", assessment: "", remarks: "", ...extra,
});

describe("scheme rows", () => {
  it("fills missing text fields with empty strings", () => {
    const r = schemeRowsSchema.parse([{ week: 1, lesson: 1 }]);
    expect(r[0].strand).toBe("");
    expect(r[0].remarks).toBe("");
  });

  it("rejects a week or lesson out of range and too many rows", () => {
    expect(schemeRowsSchema.safeParse([{ week: 0, lesson: 1 }]).success).toBe(false);
    expect(schemeRowsSchema.safeParse([{ week: 21, lesson: 1 }]).success).toBe(false);
    expect(schemeRowsSchema.safeParse([{ week: 1, lesson: 11 }]).success).toBe(false);
    const many = Array.from({ length: MAX_SCHEME_ROWS + 1 }, () => ({ week: 1, lesson: 1 }));
    expect(schemeRowsSchema.safeParse(many).success).toBe(false);
  });

  it("rejects an over-long field rather than storing it", () => {
    expect(schemeRowsSchema.safeParse([{ week: 1, lesson: 1, outcomes: "x".repeat(1501) }]).success).toBe(false);
  });

  it("sorts by week then lesson", () => {
    expect(sortRows([row(2, 1), row(1, 2), row(1, 1)]).map((r) => `${r.week}.${r.lesson}`)).toEqual(["1.1", "1.2", "2.1"]);
  });

  it("reads damaged stored JSON as empty", () => {
    expect(parseRows("nonsense")).toEqual([]);
    expect(parseRows(null)).toEqual([]);
    expect(parseContent(42)).toEqual(EMPTY_LESSON);
  });
});

describe("lesson from a scheme row", () => {
  it("uses the sub-strand as the title and carries the planning fields across", () => {
    const l = lessonFromSchemeRow(row(3, 2, { strand: "Numbers", subStrand: "Fractions", outcomes: "Add fractions", experiences: "Fold paper", resources: "Charts", assessment: "Oral questions" }));
    expect(l.topic).toBe("Fractions");
    expect(l.content.outcomes).toBe("Add fractions");
    expect(l.content.development).toBe("Fold paper");
    expect(l.content.resources).toBe("Charts");
    expect(l.content.assessment).toBe("Oral questions");
    expect(l.content.reflection).toBe("");
  });

  it("falls back to the strand, then to the week and lesson", () => {
    expect(lessonFromSchemeRow(row(1, 1, { strand: "Numbers" })).topic).toBe("Numbers");
    expect(lessonFromSchemeRow(row(4, 3)).topic).toBe("Week 4, lesson 3");
  });
});

describe("who may plan for which class", () => {
  const pairs = [{ subjectId: "math", classLevelId: "g7" }];
  it("lets a scoped teacher plan only for an assigned pair", () => {
    expect(pairAllowed(pairs, "math", "g7")).toBe(true);
    expect(pairAllowed(pairs, "math", "g8")).toBe(false);
    expect(pairAllowed(pairs, "eng", "g7")).toBe(false);
    expect(pairAllowed([], "math", "g7")).toBe(false);
  });

  it("lets everyone else (no restriction) plan for anything", () => {
    expect(pairAllowed(null, "math", "g7")).toBe(true);
  });

  it("collapses several streams of one class into one pair", () => {
    const p = pairsFromAssignments([
      { subjectId: "math", stream: { classLevelId: "g7" } },
      { subjectId: "math", stream: { classLevelId: "g7" } },
      { subjectId: "eng", stream: { classLevelId: "g7" } },
    ]);
    expect(p).toEqual([{ subjectId: "math", classLevelId: "g7" }, { subjectId: "eng", classLevelId: "g7" }]);
  });
});

describe("picking rows", () => {
  const rows = [row(1, 1), row(1, 2), row(2, 1)];
  it("keeps the given order, drops repeats and out-of-range indexes", () => {
    expect(pickRows(rows, [2, 0, 2, 9, -1, 1.5]).map((r) => `${r.week}.${r.lesson}`)).toEqual(["2.1", "1.1"]);
  });
});

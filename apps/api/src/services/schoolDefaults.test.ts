import { describe, expect, it } from "vitest";
import {
  SCHOOL_CODE_PATTERN,
  defaultCalendar,
  defaultsFor,
  generateTempPassword,
  makeSchoolCode,
  schoolCodePrefix,
} from "./schoolDefaults.js";

describe("defaultsFor", () => {
  it("gives a KCSE school Forms 1-4, a ranked scale and unique subject codes", () => {
    const d = defaultsFor("KCSE_844");
    expect(d.classLevels.map((c) => c.name)).toEqual(["Form 1", "Form 2", "Form 3", "Form 4"]);
    expect(d.gradeScale.rankingPolicy).toBe("COMPETITION");
    expect(d.gradeScale.boundaries.length).toBeGreaterThan(5);
    const codes = d.subjects.map((s) => s.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const core of ["English", "Kiswahili", "Mathematics"]) {
      expect(d.subjects.find((s) => s.name === core)?.compulsory).toBe(true);
    }
  });

  it("gives a CBC school junior grades, no ranking and descriptors", () => {
    const d = defaultsFor("CBC_CBE");
    expect(d.classLevels.map((c) => c.name)).toEqual(["Grade 7", "Grade 8", "Grade 9"]);
    expect(d.gradeScale.rankingPolicy).toBe("NONE");
    expect(d.gradeScale.boundaries.every((b) => !!b.descriptor)).toBe(true);
    expect(d.subjects.every((s) => s.compulsory)).toBe(true);
  });

  it("only uses departments that subjects belong to", () => {
    for (const c of ["KCSE_844", "CBC_CBE"] as const) {
      const d = defaultsFor(c);
      expect(new Set(d.subjects.map((s) => s.department))).toEqual(new Set(d.departments));
    }
  });
});

describe("defaultCalendar", () => {
  it("makes three ordered terms inside the year", () => {
    const c = defaultCalendar(2027);
    expect(c.year.name).toBe("2027");
    expect(c.terms.map((t) => t.name)).toEqual(["Term 1", "Term 2", "Term 3"]);
    for (let i = 0; i < 3; i++) {
      expect(c.terms[i].startDate < c.terms[i].endDate).toBe(true);
      expect(c.terms[i].startDate >= c.year.startDate && c.terms[i].endDate <= c.year.endDate).toBe(true);
      if (i > 0) expect(c.terms[i].startDate > c.terms[i - 1].endDate).toBe(true);
    }
  });
});

describe("generateTempPassword", () => {
  it("is 12 characters with upper, lower and digit and no look-alikes", () => {
    for (let i = 0; i < 200; i++) {
      const p = generateTempPassword();
      expect(p).toHaveLength(12);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[0-9]/);
      expect(p).not.toMatch(/[O0lI1]/);
    }
  });

  it("differs between calls", () => {
    expect(new Set(Array.from({ length: 50 }, () => generateTempPassword())).size).toBe(50);
  });
});

describe("school codes", () => {
  it("builds a prefix from the name", () => {
    expect(schoolCodePrefix("Moi Girls High School")).toBe("MGH");
    expect(schoolCodePrefix("Alliance")).toBe("ALLI");
    expect(schoolCodePrefix("St. Mary's School of the Rift")).toBe("SMSR");
    expect(schoolCodePrefix("123")).toBe("SCH");
  });

  it("makes codes that pass the pattern", () => {
    for (const name of ["Moi Girls High School", "Alliance", "123", "Kenya High"]) {
      expect(makeSchoolCode(name)).toMatch(SCHOOL_CODE_PATTERN);
    }
  });
});

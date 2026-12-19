import { describe, expect, it } from "vitest";
import {
  SCHOOL_CODE_PATTERN,
  defaultCalendar,
  defaultsFor,
  defaultsForType,
  curriculumOf,
  nextLevel,
  subjectMatrix,
  SCHOOL_TYPES,
  generateTempPassword,
  makeSchoolCode,
  schoolCodePrefix,
} from "./schoolDefaults.js";

describe("defaultsFor", () => {
  it("gives a KCSE school Forms 1-4, a ranked scale and unique subject codes", () => {
    const d = defaultsFor("KCSE_844");
    expect(d.classLevels.map((c) => c.name)).toEqual(["Form 1", "Form 2", "Form 3", "Form 4"]);
    const scale = d.gradeScales.find((g) => g.isDefault)!;
    expect(scale.rankingPolicy).toBe("COMPETITION");
    expect(scale.meanMethod).toBe("POINTS");
    expect(scale.subjectRule).toBe("BEST_SEVEN");
    expect(scale.boundaries.length).toBeGreaterThan(5);
    const codes = d.subjects.map((s) => s.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const core of ["English", "Kiswahili", "Mathematics"]) {
      expect(d.subjects.find((s) => s.name === core)?.compulsory).toBe(true);
    }
  });

  it("gives a CBC school junior grades, no ranking and descriptors", () => {
    const d = defaultsFor("CBC_CBE");
    expect(d.classLevels.map((c) => c.name)).toEqual(["Grade 7", "Grade 8", "Grade 9"]);
    for (const g of d.gradeScales) {
      expect(g.rankingPolicy).toBe("NONE");
      expect(g.boundaries.every((b) => !!b.descriptor)).toBe(true);
    }
    expect(d.subjects.every((s) => s.compulsory)).toBe(true);
  });

  it("only uses departments that subjects belong to", () => {
    for (const t of SCHOOL_TYPES) {
      const d = defaultsForType(t);
      expect(new Set(d.subjects.map((s) => s.department))).toEqual(new Set(d.departments));
    }
  });
});

describe("defaultsForType", () => {
  it("maps school types to a curriculum", () => {
    expect(curriculumOf("SECONDARY_844")).toBe("KCSE_844");
    for (const t of ["PRIMARY", "JUNIOR", "BASIC_EDUCATION"] as const) expect(curriculumOf(t)).toBe("CBC_CBE");
  });

  it("gives a primary school PP1 to Grade 6 in the right stages", () => {
    const d = defaultsForType("PRIMARY");
    expect(d.classLevels.map((c) => c.name)).toEqual(["PP1", "PP2", "Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5", "Grade 6"]);
    const phase = Object.fromEntries(d.classLevels.map((c) => [c.name, c.phase]));
    expect(phase["PP2"]).toBe("PRE_PRIMARY");
    expect(phase["Grade 3"]).toBe("LOWER_PRIMARY");
    expect(phase["Grade 4"]).toBe("UPPER_PRIMARY");
    expect(phase["Grade 6"]).toBe("UPPER_PRIMARY");
  });

  it("gives a basic education school every stage from PP1 to Grade 9, in order", () => {
    const d = defaultsForType("BASIC_EDUCATION");
    expect(d.classLevels).toHaveLength(11);
    expect(d.classLevels.map((c) => c.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(new Set(d.classLevels.map((c) => c.phase))).toEqual(
      new Set(["PRE_PRIMARY", "LOWER_PRIMARY", "UPPER_PRIMARY", "JUNIOR_SCHOOL"]),
    );
  });

  it("keeps subject codes and names unique within every school type", () => {
    for (const t of SCHOOL_TYPES) {
      const d = defaultsForType(t);
      expect(new Set(d.subjects.map((s) => s.code)).size).toBe(d.subjects.length);
      expect(new Set(d.subjects.map((s) => s.name)).size).toBe(d.subjects.length);
    }
  });

  it("offers the right learning areas at each stage", () => {
    const d = defaultsForType("BASIC_EDUCATION");
    const m = subjectMatrix(d);
    const areas = (level: string) =>
      m.filter((x) => x.levelName === level).map((x) => d.subjects.find((s) => s.code === x.subjectCode)!.name);
    expect(areas("PP1")).toEqual(
      expect.arrayContaining(["Language Activities", "Mathematical Activities", "Environmental Activities", "Psychomotor and Creative Activities", "Religious Education Activities"]),
    );
    expect(areas("PP1")).not.toContain("English");
    expect(areas("Grade 2")).toEqual(expect.arrayContaining(["English Language Activities", "Kiswahili Language Activities", "Indigenous Language Activities", "Creative Activities"]));
    expect(areas("Grade 5")).toEqual(expect.arrayContaining(["English", "Science and Technology", "Agriculture and Nutrition", "Social Studies", "Creative Arts"]));
    expect(areas("Grade 5")).not.toContain("Integrated Science");
    expect(areas("Grade 8")).toEqual(expect.arrayContaining(["Integrated Science", "Pre-Technical Studies", "Business Studies", "Health Education"]));
    expect(areas("Grade 8")).not.toContain("Science and Technology");
  });

  it("gives every class level at least five learning areas", () => {
    for (const t of SCHOOL_TYPES) {
      const d = defaultsForType(t);
      for (const level of d.classLevels) {
        expect(subjectMatrix(d).filter((x) => x.levelName === level.name).length).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it("only gives early years levels entry to schools that have pre-primary or lower primary", () => {
    expect(defaultsForType("PRIMARY").gradeScales.some((g) => g.entryMode === "LEVELS")).toBe(true);
    expect(defaultsForType("BASIC_EDUCATION").gradeScales.some((g) => g.entryMode === "LEVELS")).toBe(true);
    expect(defaultsForType("JUNIOR").gradeScales.some((g) => g.entryMode === "LEVELS")).toBe(false);
    expect(defaultsForType("SECONDARY_844").gradeScales.some((g) => g.entryMode === "LEVELS")).toBe(false);
  });

  it("has exactly one default grade scale, and none of them ranks learners under CBC", () => {
    for (const t of SCHOOL_TYPES) {
      const d = defaultsForType(t);
      expect(d.gradeScales.filter((g) => g.isDefault)).toHaveLength(1);
      if (t !== "SECONDARY_844") expect(d.gradeScales.every((g) => g.rankingPolicy === "NONE")).toBe(true);
    }
  });
});

describe("nextLevel", () => {
  it("finds the following class level and stops at the end", () => {
    const all = defaultsForType("BASIC_EDUCATION").classLevels;
    expect(nextLevel(all[0], all)?.name).toBe("PP2");
    expect(nextLevel(all[1], all)?.name).toBe("Grade 1");
    expect(nextLevel(all[10], all)).toBeNull();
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

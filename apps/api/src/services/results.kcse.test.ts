import { beforeEach, describe, expect, it, vi } from "vitest";
import { CBE_DEFAULT_BOUNDARIES, KCSE_DEFAULT_BOUNDARIES } from "./grading.js";

// The database is replaced by a small in-memory exam, so the KCSE wiring in computeExamResults
// can be checked without PostgreSQL. All names here are invented.
const db = vi.hoisted(() => ({ exam: null as unknown, students: [] as unknown[], records: [] as unknown[] }));

vi.mock("../lib/prisma.js", () => ({
  prisma: {
    exam: { findFirst: async () => db.exam },
    student: { findMany: async () => db.students },
    studentSubject: { findMany: async () => [] },
    learnerTermRecord: { findMany: async () => db.records },
  },
}));

import { computeExamResults, termRecordsFor } from "./results.js";

const SUBJECTS = [
  { code: "101", name: "English", group: "COMPULSORY" },
  { code: "102", name: "Kiswahili", group: "COMPULSORY" },
  { code: "121", name: "Mathematics", group: "COMPULSORY" },
  { code: "231", name: "Biology", group: "SCIENCE" },
  { code: "232", name: "Physics", group: "SCIENCE" },
  { code: "233", name: "Chemistry", group: "SCIENCE" },
  { code: "311", name: "History", group: "HUMANITY" },
  { code: "312", name: "Geography", group: "HUMANITY" },
  { code: "313", name: "CRE", group: "HUMANITY" },
  { code: "441", name: "Home Science", group: "APPLIED" },
];

function makeExam(kcse: boolean) {
  return {
    id: "e1",
    name: "End of Term 3",
    status: "PUBLISHED",
    classLevelId: null,
    term: { name: "Term 3", academicYear: { name: "2026" } },
    gradeScale: {
      name: kcse ? "KCSE 12-point" : "CBE 4-level",
      curriculum: kcse ? "KCSE_844" : "CBC_CBE",
      rankingPolicy: kcse ? "COMPETITION" : "NONE",
      meanMethod: kcse ? "POINTS" : "PERCENT",
      subjectRule: kcse ? "BEST_SEVEN" : "ALL",
      entryMode: "MARKS",
      decimals: 1,
      rounding: "HALF_UP",
      boundaries: kcse ? KCSE_DEFAULT_BOUNDARIES : CBE_DEFAULT_BOUNDARIES,
    },
    subjects: SUBJECTS.map((s, i) => ({
      id: `es${i}`,
      subjectId: `sub${i}`,
      maxMarks: 100,
      weight: 1,
      components: null,
      subject: { name: s.name, code: s.code, group: s.group, compulsory: true },
    })),
  };
}

type Entry = number | "ABSENT";
function learner(id: string, first: string, entries: Entry[]) {
  return {
    id,
    admissionNumber: id.toUpperCase(),
    firstName: first,
    lastName: "Sample",
    gender: "FEMALE",
    stream: { name: "East", classLevel: { name: "Form 4" } },
    marks: entries.map((e, i) => ({
      examSubjectId: `es${i}`,
      score: e === "ABSENT" ? null : e,
      status: e === "ABSENT" ? "ABSENT" : "PRESENT",
    })),
  };
}

// English, Kiswahili, Maths, Biology, Physics, Chemistry, History, Geography, CRE, Home Science
const ADA: Entry[] = [80, 70, 65, 75, 60, 50, 55, 40, 30, 45];
const BEN: Entry[] = [60, 60, "ABSENT", 50, 50, 45, 40, 35, 30, 30];

describe("computeExamResults with the KCSE rule", () => {
  beforeEach(() => {
    db.exam = makeExam(true);
    db.students = [learner("a1", "Ada", ADA), learner("b2", "Ben", BEN)];
  });

  it("grades the mean from the best seven subjects, in points", async () => {
    const out = (await computeExamResults("school", "e1", {}))!;
    const ada = out.results.find((r) => r.admissionNumber === "A1")!;
    // 12-point scale: English 12, Kiswahili 10, Maths 9, Biology 11 and Physics 8, History 7, then Chemistry 6
    expect(ada.totalPoints).toBe(31 + 19 + 7 + 6);
    expect(ada.meanPoints).toBe(9);
    expect(ada.meanGrade).toBe("B");
    expect(ada.bestSeven).toEqual({ count: 7, complete: true });
    expect(out.exam.meanRule).toBe("BEST_SEVEN");
  });

  it("flags which subjects counted", async () => {
    const out = (await computeExamResults("school", "e1", {}))!;
    const ada = out.results.find((r) => r.admissionNumber === "A1")!;
    const counted = Object.fromEntries(ada.subjects.map((s) => [s.subject, s.counted]));
    expect(counted).toMatchObject({
      English: true,
      Kiswahili: true,
      Mathematics: true,
      Biology: true,
      Physics: true,
      History: true,
      Chemistry: true, // the best subject left over
      Geography: false,
      CRE: false,
      "Home Science": false,
    });
  });

  it("does not count an absent subject as zero, and marks the learner's mean as incomplete", async () => {
    const out = (await computeExamResults("school", "e1", {}))!;
    const ben = out.results.find((r) => r.admissionNumber === "B2")!;
    // Maths absent: English 8, Kiswahili 8, sciences 6 and 6, History 4, Chemistry 5 = 37 over 6 subjects
    expect(ben.totalPoints).toBe(37);
    expect(ben.bestSeven).toEqual({ count: 6, complete: false });
    expect(ben.meanPoints).toBeCloseTo(6.17, 2);
    expect(ben.meanGrade).toBe("C");
    expect(ben.subjects.find((s) => s.subject === "Mathematics")!.counted).toBe(false);
  });

  it("ranks by mean points", async () => {
    const out = (await computeExamResults("school", "e1", {}))!;
    expect(out.results.map((r) => [r.admissionNumber, r.rank])).toEqual([
      ["A1", 1],
      ["B2", 2],
    ]);
  });

  it("ranks a learner with a higher mean percent below one with more points", async () => {
    // Cy scores 62 everywhere (8 points per subject, mean 8) while Ada has mean points 9.
    db.students = [learner("c3", "Cy", Array(10).fill(62)), learner("a1", "Ada", ADA)];
    const out = (await computeExamResults("school", "e1", {}))!;
    const cy = out.results.find((r) => r.admissionNumber === "C3")!;
    const ada = out.results.find((r) => r.admissionNumber === "A1")!;
    expect(cy.meanPercent!).toBeGreaterThan(ada.meanPercent!);
    expect(ada.rank).toBe(1);
    expect(cy.rank).toBe(2);
  });
});

describe("subject groups not set", () => {
  it("flags it instead of quietly counting a single subject", async () => {
    const exam = makeExam(true);
    exam.subjects.forEach((es) => (es.subject.group = "OTHER")); // a school created before groups existed
    db.exam = exam;
    db.students = [learner("a1", "Ada", ADA)];
    const out = (await computeExamResults("school", "e1", {}))!;
    expect(out.exam.groupsMissing).toBe(true);
  });

  it("does not flag a properly set up school", async () => {
    db.exam = makeExam(true);
    db.students = [learner("a1", "Ada", ADA)];
    const out = (await computeExamResults("school", "e1", {}))!;
    expect(out.exam.groupsMissing).toBe(false);
  });
});

describe("computeExamResults without the KCSE rule", () => {
  it("keeps grading by mean percent and counts every scored subject", async () => {
    db.exam = makeExam(false);
    db.students = [learner("a1", "Ada", ADA)];
    const out = (await computeExamResults("school", "e1", {}))!;
    const ada = out.results[0];
    expect(out.exam.meanRule).toBe("ALL");
    expect(ada.bestSeven).toBeNull();
    expect(ada.subjects.every((s) => s.counted)).toBe(true);
    expect(ada.rank).toBeNull(); // CBC ranks nobody
  });
});

describe("termRecordsFor", () => {
  it("keys attendance and remarks by learner and leaves learners without a record out", async () => {
    db.records = [
      { studentId: "a1", daysOpen: 62, daysPresent: 58, classTeacherComment: "Steady term.", headTeacherComment: null },
    ];
    const out = await termRecordsFor("school", "t3", ["a1", "b2"]);
    expect(out).toEqual({
      a1: { daysOpen: 62, daysPresent: 58, classTeacherComment: "Steady term.", headTeacherComment: "" },
    });
  });

  it("does no lookup for an empty class", async () => {
    expect(await termRecordsFor("school", "t3", [])).toEqual({});
  });
});

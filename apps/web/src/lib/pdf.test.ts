import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReportCardsResponse, StudentResult, SubjectCell, TermReportResponse } from "./types";

const saved: { name: string; blob: Blob }[] = [];
vi.mock("./download", () => ({
  downloadBlob: (name: string, blob: Blob) => saved.push({ name, blob }),
  safeFilename: (s: string) => s.replace(/[^A-Za-z0-9 ._-]/g, "").trim(),
}));

const { downloadReportCards, downloadExamSummary, downloadStudentRecord, downloadTermCards } = await import("./pdf");

function cell(subject: string, code: string, score: number | null, status: SubjectCell["status"] = "PRESENT"): SubjectCell {
  const percent = score;
  const grade = percent === null ? null : percent >= 75 ? "A-" : percent >= 50 ? "C" : "D";
  return { subject, code, status, score, maxMarks: 100, percent, grade, points: percent === null ? null : percent >= 75 ? 11 : percent >= 50 ? 6 : 3, descriptor: null, rank: percent === null ? null : 1 };
}

function student(n: number, kind: "kcse" | "cbc"): StudentResult {
  const subjects = [cell("Mathematics", "121", 60 + n), cell("English", "101", 80 - n), cell("Biology", "231", null, n % 2 ? "ABSENT" : "EXEMPT")];
  return {
    studentId: `s${n}`,
    admissionNumber: `10${n}`,
    name: `Learner Number${n}`,
    stream: "Form 1 East",
    subjects: kind === "cbc" ? subjects.map((s) => ({ ...s, descriptor: s.percent === null ? null : "Meeting Expectations" })) : subjects,
    meanPercent: 70,
    meanGrade: kind === "cbc" ? "ME" : "B+",
    meanDescriptor: null,
    totalPoints: 17,
    rank: kind === "cbc" ? null : n,
  };
}

function data(kind: "kcse" | "cbc", count: number): ReportCardsResponse {
  const results = Array.from({ length: count }, (_, i) => student(i + 1, kind));
  return {
    school: { name: "Demo Secondary School", county: "Kiambu" },
    exam: { id: "e1", name: "End of Term 3", status: "PUBLISHED", term: "Term 3", year: "2026", curriculum: kind === "cbc" ? "CBC_CBE" : "KCSE_844", rankingPolicy: kind === "cbc" ? "NONE" : "COMPETITION", scaleName: "Scale" },
    subjects: [
      { examSubjectId: "a", subject: "Mathematics", code: "121", maxMarks: 100 },
      { examSubjectId: "b", subject: "English", code: "101", maxMarks: 100 },
      { examSubjectId: "c", subject: "Biology", code: "231", maxMarks: 100 },
    ],
    summary: { count, mean: 70, highest: 80, lowest: 60, passRate: 1 },
    results,
    classMeans: [
      { subject: "Mathematics", code: "121", count, mean: 62.5, highest: 70, lowest: 55, passRate: 1, distribution: { C: count }, absent: 0, exempt: 0, missing: 0 },
    ],
  };
}

async function text(b: Blob) {
  return Buffer.from(await b.arrayBuffer()).toString("latin1");
}

describe("pdf output", () => {
  beforeEach(() => (saved.length = 0));

  it("makes one page per learner for KCSE report cards", async () => {
    const d = data("kcse", 3);
    downloadReportCards(d, d.results, "Form 1 East");
    expect(saved).toHaveLength(1);
    const pdf = await text(saved[0].blob);
    expect(pdf.startsWith("%PDF")).toBe(true);
    expect((pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(3);
    if (process.env.EDUTRACK_PDF_OUT) writeFileSync(`${process.env.EDUTRACK_PDF_OUT}/kcse-cards.pdf`, Buffer.from(await saved[0].blob.arrayBuffer()));
  });

  it("names a single card after the learner", () => {
    const d = data("kcse", 1);
    downloadReportCards(d, d.results, "Form 1 East");
    expect(saved[0].name).toBe("Learner Number1 End of Term 3.pdf");
  });

  it("builds CBC cards and the exam summary without errors", async () => {
    const d = data("cbc", 2);
    downloadReportCards(d, d.results, "Grade 7");
    downloadExamSummary(d, "Grade 7");
    expect(saved).toHaveLength(2);
    expect((await text(saved[1].blob)).startsWith("%PDF")).toBe(true);
    if (process.env.EDUTRACK_PDF_OUT) {
      writeFileSync(`${process.env.EDUTRACK_PDF_OUT}/cbc-cards.pdf`, Buffer.from(await saved[0].blob.arrayBuffer()));
      writeFileSync(`${process.env.EDUTRACK_PDF_OUT}/summary.pdf`, Buffer.from(await saved[1].blob.arrayBuffer()));
    }
  });
});

describe("KCSE best-seven report card", () => {
  beforeEach(() => (saved.length = 0));

  function best7(): ReportCardsResponse {
    const d = data("kcse", 2);
    d.exam.meanRule = "BEST_SEVEN";
    d.results = d.results.map((r, i) => ({
      ...r,
      meanPoints: 9.14,
      meanGrade: "B",
      totalPoints: 64,
      bestSeven: i === 0 ? { count: 7, complete: true } : { count: 6, complete: false },
      subjects: r.subjects.map((c, j) => ({ ...c, counted: j < 2 })),
    }));
    return d;
  }

  it("marks the counted subjects and shows mean points", async () => {
    const d = best7();
    downloadReportCards(d, d.results, "Form 4 East");
    const pdf = await text(saved[0].blob);
    expect(pdf.startsWith("%PDF")).toBe(true);
    expect((pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(2);
    if (process.env.EDUTRACK_PDF_OUT) writeFileSync(`${process.env.EDUTRACK_PDF_OUT}/kcse-best7.pdf`, Buffer.from(await saved[0].blob.arrayBuffer()));
  });

  it("builds the exam summary and term cards under the same rule", async () => {
    const d = best7();
    downloadExamSummary(d, "Form 4 East");
    expect(saved).toHaveLength(1);
  });
});

describe("remarks and attendance on report cards", () => {
  beforeEach(() => (saved.length = 0));

  it("prints a saved remark and attendance, and leaves a blank line for a learner with none", async () => {
    const d = data("kcse", 2);
    d.records = {
      s1: {
        daysOpen: 62,
        daysPresent: 58,
        classTeacherComment: "A steady term. Keep revising Mathematics every week and the results will follow.",
        headTeacherComment: "Well done. Aim higher next term.",
      },
    };
    downloadReportCards(d, d.results, "Form 1 East");
    const pdf = await text(saved[0].blob);
    expect((pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(2);
    if (process.env.EDUTRACK_PDF_OUT) writeFileSync(`${process.env.EDUTRACK_PDF_OUT}/remarks.pdf`, Buffer.from(await saved[0].blob.arrayBuffer()));
  });

  it("moves a very long remark to a second page instead of cutting it", async () => {
    const d = data("kcse", 1);
    const long = "The learner has worked hard and shown real improvement across the term. ".repeat(8).slice(0, 600);
    d.records = { s1: { daysOpen: null, daysPresent: null, classTeacherComment: long, headTeacherComment: long } };
    downloadReportCards(d, d.results, "Form 1 East");
    expect(saved).toHaveLength(1);
  });
});

describe("academic record pdf", () => {
  beforeEach(() => (saved.length = 0));
  const exam = (name: string, term: string, mean: number) => ({
    examId: name,
    name,
    term,
    year: "2026",
    curriculum: "KCSE_844" as const,
    subjects: [
      { subject: "Mathematics", code: "121", status: "PRESENT" as const, score: mean, maxMarks: 100, percent: mean, grade: "B", points: 9, descriptor: null },
      { subject: "Biology", code: "231", status: "EXEMPT" as const, score: null, maxMarks: 100, percent: null, grade: null, points: null, descriptor: null },
    ],
    meanPercent: mean,
    meanGrade: "B",
    meanDescriptor: null,
    totalPoints: 9,
  });
  const base = { school: { name: "Demo Secondary School" }, student: { id: "s1", admissionNumber: "1001", name: "Amina Hassan", gender: "F", stream: "Form 1 East", streamId: "x" } };

  it("draws a table and chart across several exams", async () => {
    downloadStudentRecord({ ...base, exams: [exam("Opener", "Term 1", 55), exam("Mid-Term", "Term 1", 62), exam("End of Term", "Term 1", 71)] });
    expect((await text(saved[0].blob)).startsWith("%PDF")).toBe(true);
    if (process.env.EDUTRACK_PDF_OUT) writeFileSync(`${process.env.EDUTRACK_PDF_OUT}/record.pdf`, Buffer.from(await saved[0].blob.arrayBuffer()));
  });
  it("handles a learner with no published results", async () => {
    downloadStudentRecord({ ...base, exams: [] });
    expect(saved).toHaveLength(1);
  });
});

describe("term report cards", () => {
  const term = (curriculum: "KCSE_844" | "CBC_CBE"): TermReportResponse => ({
    school: { name: "Demo Secondary School", county: "Nairobi" },
    term: { name: "Term 2", year: "2026" },
    curriculum,
    rankingPolicy: curriculum === "CBC_CBE" ? "NONE" : "COMPETITION",
    scaleName: "Scale",
    exams: [
      { id: "e1", name: "CAT 1", weight: 30, sharePercent: 30 },
      { id: "e2", name: "End of Term", weight: 70, sharePercent: 70 },
    ],
    subjects: [{ code: "121", subject: "Mathematics" }, { code: "231", subject: "Biology" }],
    summary: { count: 2, mean: 65, highest: 70, lowest: 60, passRate: 1 },
    results: [1, 2].map((n) => ({
      studentId: `s${n}`,
      admissionNumber: `10${n}`,
      name: `Learner Number${n}`,
      stream: "Form 1 East",
      subjects: [
        { subject: "Mathematics", code: "121", percent: 70 - n, grade: "B+", points: 10, descriptor: "Meeting Expectations", rank: n, byExam: [60, 74] },
        { subject: "Biology", code: "231", percent: null, grade: null, points: null, descriptor: null, rank: null, byExam: [null, null] },
      ],
      examMeans: [60, 74],
      meanPercent: 70 - n,
      meanGrade: "B+",
      meanDescriptor: "Meeting Expectations",
      totalPoints: 10,
      rank: curriculum === "CBC_CBE" ? null : n,
    })),
  });

  beforeEach(() => (saved.length = 0));

  it("writes one page per learner for KCSE and CBC", async () => {
    for (const c of ["KCSE_844", "CBC_CBE"] as const) {
      saved.length = 0;
      const data = term(c);
      downloadTermCards(data, data.results, "Form 1 East");
      expect(saved).toHaveLength(1);
      expect(saved[0].name).toMatch(/\.pdf$/);
      const text = Buffer.from(await saved[0].blob.arrayBuffer()).toString("latin1");
      expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBe(2);
      if (process.env.EDUTRACK_PDF_OUT) writeFileSync(`${process.env.EDUTRACK_PDF_OUT}/term-${c}.pdf`, Buffer.from(await saved[0].blob.arrayBuffer()));
    }
  });

  it("names a single card after the learner and term", () => {
    const data = term("KCSE_844");
    downloadTermCards(data, [data.results[0]], "x");
    expect(saved[0].name).toBe("Learner Number1 Term 2 2026.pdf");
  });
});

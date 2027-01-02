import { beforeEach, describe, expect, it, vi } from "vitest";
import { CBC_LABELS } from "./teaching";
import type { Lesson, Scheme } from "./types";

const saved: { name: string; blob: Blob }[] = [];
vi.mock("./download", () => ({
  downloadBlob: (name: string, blob: Blob) => saved.push({ name, blob }),
  safeFilename: (s: string) => s.replace(/[^A-Za-z0-9 ._-]/g, "").trim(),
}));

const { downloadLesson, downloadScheme } = await import("./pdfTeaching");

const refs = {
  subject: { id: "m", name: "Mathematics", code: "121" },
  classLevel: { id: "g7", name: "Grade 7" },
  term: { id: "t1", name: "Term 1", year: "2027" },
  author: { id: "u1", firstName: "Sample", lastName: "Teacher" },
  updatedAt: "2027-01-02T08:00:00.000Z",
};

const scheme: Scheme = {
  ...refs,
  id: "s1",
  title: "Term 1 scheme",
  rowCount: 2,
  rows: [
    { week: 1, lesson: 1, strand: "Numbers", subStrand: "Whole numbers", outcomes: "Read and write numbers", inquiry: "Why do we count?", experiences: "Count objects", resources: "Counters", assessment: "Oral", remarks: "" },
    { week: 1, lesson: 2, strand: "Numbers", subStrand: "Fractions", outcomes: "Add fractions", inquiry: "", experiences: "Fold paper", resources: "Charts", assessment: "Written", remarks: "Revise" },
  ],
};

const lesson: Lesson = {
  ...refs,
  id: "l1",
  topic: "Adding fractions",
  date: "2027-01-12",
  durationMinutes: 40,
  status: "DRAFT",
  scheme: null,
  content: {
    strand: "Numbers", subStrand: "Fractions", outcomes: "Add fractions with like denominators", inquiry: "", competencies: "Critical thinking", values: "Respect",
    resources: "Paper strips", introduction: "Recall halves", development: "Fold and add", conclusion: "Summarise", assessment: "Exit question", reflection: "",
  },
};

const text = async (b: Blob) => Buffer.from(await b.arrayBuffer()).toString("latin1");
beforeEach(() => (saved.length = 0));

describe("teaching PDFs", () => {
  it("prints a scheme of work without the library fingerprint", async () => {
    downloadScheme(scheme, "Sample Junior School", CBC_LABELS);
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe("Scheme of work Mathematics Grade 7 Term 1 2027.pdf");
    const t = await text(saved[0].blob);
    expect(t.startsWith("%PDF")).toBe(true);
    expect(t).not.toMatch(/jsPDF \d/);
  });

  it("prints a lesson plan, and an empty scheme does not fail", async () => {
    downloadLesson(lesson, "Sample Junior School", CBC_LABELS);
    downloadScheme({ ...scheme, rows: [], rowCount: 0 }, "Sample Junior School", CBC_LABELS);
    expect(saved).toHaveLength(2);
    expect(saved[0].name).toBe("Lesson plan Adding fractions Grade 7.pdf");
    expect((await text(saved[0].blob)).startsWith("%PDF")).toBe(true);
  });
});

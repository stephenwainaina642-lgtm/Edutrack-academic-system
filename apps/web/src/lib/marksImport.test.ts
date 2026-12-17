import { describe, expect, it } from "vitest";
import { parseCsv, parseMarksTable, planImport, toCsv } from "./marksImport";
import type { SheetRow } from "./types";

const sheet: SheetRow[] = [
  { studentId: "s1", admissionNumber: "1001", name: "A", stream: "Form 1 East", score: null, status: "MISSING" },
  { studentId: "s2", admissionNumber: "1002", name: "B", stream: "Form 1 East", score: null, status: "MISSING" },
  { studentId: "s3", admissionNumber: "1003", name: "C", stream: "Form 1 East", score: null, status: "MISSING" },
];

describe("csv", () => {
  it("parses quotes, commas, CRLF and BOM", () => {
    const rows = parseCsv('\uFEFFadmission,name\r\n1001,"Ng\'ang\'a, John"\r\n1002,"Say ""hi"""\r\n');
    expect(rows).toEqual([
      ["admission", "name"],
      ["1001", "Ng'ang'a, John"],
      ["1002", 'Say "hi"'],
    ]);
  });
  it("round-trips through toCsv", () => {
    const rows = [["a", "b,c"], ["x\"y", null as unknown as string]];
    expect(parseCsv(toCsv(rows))[0]).toEqual(["a", "b,c"]);
  });
});

describe("parseMarksTable", () => {
  it("finds columns by common header names", () => {
    const r = parseMarksTable([["Adm No", "Marks"], ["1001", "56"]]);
    expect(r.entries[0]).toMatchObject({ admissionNumber: "1001", score: 56, status: "PRESENT" });
  });
  it("reads absent and exempt tokens, and leaves blanks unchanged", () => {
    const r = parseMarksTable([["admission", "score"], ["1001", "ABS"], ["1002", "ex"], ["1003", ""]]);
    expect(r.entries.map((e) => e.status)).toEqual(["ABSENT", "EXEMPT", null]);
  });
  it("treats a literal 0 as a real score, not as blank", () => {
    const r = parseMarksTable([["admission", "score"], ["1001", "0"]]);
    expect(r.entries[0]).toMatchObject({ score: 0, status: "PRESENT" });
  });
  it("reports a missing admission column", () => {
    expect(parseMarksTable([["name", "score"], ["x", "1"]]).fileError).toMatch(/Admission/);
  });
  it("flags non-numeric scores", () => {
    const r = parseMarksTable([["admission", "score"], ["1001", "forty"]]);
    expect(r.entries[0].error).toMatch(/not a number/);
  });
  it("accepts an explicit status column", () => {
    const r = parseMarksTable([["admission", "score", "status"], ["1001", "", "absent"]]);
    expect(r.entries[0].status).toBe("ABSENT");
  });
});

describe("planImport", () => {
  it("builds updates and reports unknown, duplicate and out-of-range rows", () => {
    const parsed = parseMarksTable([
      ["admission", "score"],
      ["1001", "80"],
      ["1002", "120"],
      ["9999", "50"],
      ["1001", "70"],
      ["1003", "A"],
    ]);
    const plan = planImport(sheet, parsed.entries, 100);
    expect(plan.updates.get("s1")).toEqual({ score: 80, status: "PRESENT" });
    expect(plan.updates.get("s3")).toEqual({ score: null, status: "ABSENT" });
    expect(plan.updates.has("s2")).toBe(false);
    expect(plan.issues.map((i) => i.admissionNumber).sort()).toEqual(["1001", "1002", "9999"]);
  });
  it("respects a maximum other than 100", () => {
    const parsed = parseMarksTable([["admission", "score"], ["1001", "31"]]);
    expect(planImport(sheet, parsed.entries, 30).issues).toHaveLength(1);
  });
});

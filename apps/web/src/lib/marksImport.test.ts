import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_ROWS, csvCell, parseCsv, parseMarksTable, planImport, toCsv, uploadProblem } from "./marksImport";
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

describe("papers and CATs import", () => {
  const defs = [
    { name: "Paper 1", max: 80, weight: 50 },
    { name: "CAT", max: 30, weight: 50 },
  ];
  const run = (table: string[][]) => {
    const parsed = parseMarksTable(table, defs);
    return { parsed, plan: planImport(sheet, parsed.entries, 100, defs) };
  };
  it("reads one column per paper", () => {
    const { plan } = run([["admission", "Paper 1", "CAT"], ["1001", "60", "24"]]);
    expect(plan.updates.get("s1")).toEqual({ score: null, status: "PRESENT", comps: { "Paper 1": "60", CAT: "24" } });
  });
  it("accepts partial entry", () => {
    const { plan } = run([["admission", "Paper 1", "CAT"], ["1001", "60", ""]]);
    expect(plan.updates.get("s1")?.comps).toEqual({ "Paper 1": "60", CAT: "" });
  });
  it("marks a learner absent when every paper says ABS", () => {
    const { plan } = run([["admission", "Paper 1", "CAT"], ["1002", "ABS", "A"]]);
    expect(plan.updates.get("s2")).toEqual({ score: null, status: "ABSENT" });
  });
  it("rejects a mix of absent and a score", () => {
    const { plan } = run([["admission", "Paper 1", "CAT"], ["1001", "ABS", "20"]]);
    expect(plan.issues).toHaveLength(1);
  });
  it("rejects a paper above its own maximum", () => {
    const { plan } = run([["admission", "Paper 1", "CAT"], ["1001", "81", "10"]]);
    expect(plan.issues[0].message).toMatch(/above the maximum of 80/);
  });
  it("leaves all-blank rows unchanged", () => {
    const { plan } = run([["admission", "Paper 1", "CAT"], ["1001", "", ""]]);
    expect(plan.blank).toBe(1);
    expect(plan.updates.size).toBe(0);
  });
  it("reports when no paper columns are found", () => {
    expect(parseMarksTable([["admission", "score"], ["1001", "5"]], defs).fileError).toMatch(/Paper 1/);
  });
});

describe("importing performance levels", () => {
  const sheet = [
    { studentId: "s1", admissionNumber: "1001", name: "Ada", stream: "Grade 4 East", score: null, status: "MISSING" as const },
    { studentId: "s2", admissionNumber: "1002", name: "Ben", stream: "Grade 4 East", score: null, status: "MISSING" as const },
    { studentId: "s3", admissionNumber: "1003", name: "Cy", stream: "Grade 4 East", score: null, status: "MISSING" as const },
    { studentId: "s4", admissionNumber: "1004", name: "Di", stream: "Grade 4 East", score: null, status: "MISSING" as const },
  ];
  const eight = ["EE1", "EE2", "ME1", "ME2", "AE1", "AE2", "BE1", "BE2"];
  const four = ["EE", "ME", "AE", "BE"];

  it("reads a Level column of letters, in any case", () => {
    const parsed = parseMarksTable([["admission", "name", "level"], ["1001", "Ada", "me1"], ["1002", "Ben", " EE2 "], ["1003", "Cy", "BE"]]);
    expect(parsed.fileError).toBeUndefined();
    expect(parsed.entries.map((e) => e.level)).toEqual(["ME1", "EE2", "BE"]);
    expect(parsed.entries.every((e) => e.status === "PRESENT" && e.score === null && !e.error)).toBe(true);
  });

  it("accepts P.L and P.I as the column name, as schools write them", () => {
    expect(parseMarksTable([["Admission", "P.L"], ["1001", "AE2"]]).entries[0].level).toBe("AE2");
    expect(parseMarksTable([["Admission", "P.I"], ["1001", "AE2"]]).entries[0].level).toBe("AE2");
  });

  it("applies levels that are on the scale and reports the ones that are not", () => {
    const parsed = parseMarksTable([["admission", "level"], ["1001", "ME1"], ["1002", "ME"], ["1003", "XX"], ["1004", "ee2"]]);
    const plan = planImport(sheet, parsed.entries, 100, [], eight);
    expect(plan.updates.get("s1")).toMatchObject({ level: "ME1", status: "PRESENT", score: null });
    expect(plan.updates.get("s4")).toMatchObject({ level: "EE2" });
    // "ME" alone is not a level on the 8-level scale; "XX" is not a level at all
    expect(plan.updates.has("s2")).toBe(false);
    expect(plan.issues.map((i) => i.admissionNumber).sort()).toEqual(["1002", "1003"]);
    expect(plan.issues.find((i) => i.admissionNumber === "1002")!.message).toContain("Use one of: EE1, EE2");
  });

  it("accepts band-only levels on the 4-level scale", () => {
    const parsed = parseMarksTable([["admission", "level"], ["1001", "ME"], ["1002", "ME1"]]);
    const plan = planImport(sheet, parsed.entries, 100, [], four);
    expect(plan.updates.get("s1")).toMatchObject({ level: "ME" });
    expect(plan.issues).toHaveLength(1); // ME1 is not on the 4-level scale
  });

  it("refuses a level for a subject that is marked out of a number", () => {
    const parsed = parseMarksTable([["admission", "score"], ["1001", "ME1"]]);
    const plan = planImport(sheet, parsed.entries, 100);
    expect(plan.updates.size).toBe(0);
    expect(plan.issues[0].message).toContain("marked out of 100");
  });

  it("still lets absent and exempt through on a level sheet", () => {
    const parsed = parseMarksTable([["admission", "level"], ["1001", "ABS"], ["1002", "EX"], ["1003", ""]]);
    const plan = planImport(sheet, parsed.entries, 100, [], eight);
    expect(plan.updates.get("s1")).toMatchObject({ status: "ABSENT" });
    expect(plan.updates.get("s2")).toMatchObject({ status: "EXEMPT" });
    expect(plan.blank).toBe(1);
  });

  it("still reads numeric scores on a level sheet, so older files keep working", () => {
    const parsed = parseMarksTable([["admission", "score"], ["1001", "62"]]);
    const plan = planImport(sheet, parsed.entries, 100, [], eight);
    expect(plan.updates.get("s1")).toMatchObject({ score: 62, status: "PRESENT" });
  });
});

describe("toCsv formula safety", () => {
  it("prefixes text that a spreadsheet would run as a formula", () => {
    expect(toCsv([["=HYPERLINK(\"http://x\")", "+cmd", "-cmd", "@SUM(A1)"]])).toBe(
      `"'=HYPERLINK(""http://x"")",'+cmd,'-cmd,'@SUM(A1)`,
    );
  });
  it("leaves ordinary text and numbers alone", () => {
    expect(toCsv([["Amina", 85, -5, "+254700000000", "-12", "0712 345 678"]])).toBe("Amina,85,-5,+254700000000,-12,0712 345 678");
  });
});

describe("csvCell", () => {
  it("neutralises formulas and quotes only when needed", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("Surname, First")).toBe('"Surname, First"');
    expect(csvCell("Plain")).toBe("Plain");
    expect(csvCell(null)).toBe("");
    expect(csvCell(-5)).toBe("-5");
  });
});

describe("uploadProblem", () => {
  it("accepts ordinary files and refuses oversized ones", () => {
    expect(uploadProblem(200_000, 300)).toBeNull();
    expect(uploadProblem(MAX_UPLOAD_BYTES)).toBeNull();
    expect(uploadProblem(MAX_UPLOAD_BYTES + 1)).toContain("5 MB");
    expect(uploadProblem(1000, MAX_UPLOAD_ROWS)).toBeNull();
    expect(uploadProblem(1000, MAX_UPLOAD_ROWS + 1)).toContain("rows");
  });
});

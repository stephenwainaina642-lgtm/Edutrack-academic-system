import { unzipSync, strFromU8 } from "fflate";
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import readXlsxFile, { readSheetNames } from "read-excel-file/node";
import { classAnalysisWorkbook } from "./analysisXlsx";
import { buildXlsx, columnLetters, sheetName } from "./xlsx";
import type { ClassAnalysisResponse } from "./types";

describe("columnLetters", () => {
  it("counts like a spreadsheet", () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(columnLetters)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
  });
});

describe("sheetName", () => {
  it("removes forbidden characters, trims to 31 characters and keeps names unique", () => {
    const taken = new Set<string>();
    expect(sheetName("Results: Grade 4/East?", taken)).toBe("Results Grade 4 East");
    expect(sheetName("results grade 4 east", taken)).toBe("results grade 4 east 2");
    expect(sheetName("x".repeat(40), new Set())).toHaveLength(31);
    expect(sheetName("", new Set())).toBe("Sheet");
  });
});

describe("buildXlsx", () => {
  it("writes a package Excel can open, with no producer or author details", () => {
    const zip = unzipSync(buildXlsx([{ name: "One", rows: [["a", 1]] }]));
    expect(Object.keys(zip).sort()).toEqual(
      ["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"].sort(),
    );
    expect(Object.keys(zip).some((k) => k.startsWith("docProps"))).toBe(false);
  });

  it("round-trips text, numbers, blanks and awkward characters", async () => {
    const bytes = buildXlsx([
      {
        name: "Data",
        rows: [
          ["Name", "Score", "Note"],
          ["O'Brien & Sons <test>", 72.5, "he said \"hi\""],
          ["Zero", 0, null],
          [null, null, "after blanks"],
          ["Wanjiru Kamau-Njeri", { v: 88, style: "num1" }, "tab\there"],
        ],
      },
    ]);
    const rows = await readXlsxFile(Buffer.from(bytes));
    expect(rows[0]).toEqual(["Name", "Score", "Note"]);
    expect(rows[1]).toEqual(["O'Brien & Sons <test>", 72.5, 'he said "hi"']);
    expect(rows[2][0]).toBe("Zero");
    expect(rows[2][1]).toBe(0); // a real zero is kept, not blanked
    expect(rows[3][2]).toBe("after blanks");
    expect(rows[4][1]).toBe(88);
  });

  it("drops characters XML cannot hold instead of producing a broken file", async () => {
    const rows = await readXlsxFile(Buffer.from(buildXlsx([{ name: "X", rows: [["a\u0001b", "ok"]] }])));
    expect(rows[0]).toEqual(["ab", "ok"]);
  });

  it("refuses an empty workbook", () => {
    expect(() => buildXlsx([])).toThrow();
  });
});

function analysis(): ClassAnalysisResponse {
  const scale = [
    { grade: "BE2", minPercent: 0, maxPercent: 10, points: 0.5, descriptor: "Below Expectation" },
    { grade: "BE1", minPercent: 11, maxPercent: 20, points: 1, descriptor: "Below Expectation" },
    { grade: "ME1", minPercent: 58, maxPercent: 74, points: 6, descriptor: "Meeting Expectation" },
  ];
  const cell = (code: string, subject: string, percent: number | null, status: "PRESENT" | "ABSENT" | "EXEMPT" | "MISSING", grade: string | null) => ({
    examSubjectId: code, code, subject, status, score: percent, percent, grade, points: null, descriptor: null, rank: null,
  });
  return {
    school: { name: "Sample Junior School", address: null, motto: null, email: null, phone: null, principalName: null, county: null },
    exam: {
      id: "e1", name: "End of Term 3", status: "PUBLISHED", term: "Term 3", year: "2026", curriculum: "CBC_CBE", rankingPolicy: "COMPETITION", scaleName: "CBE 8-level", scale,
    } as unknown as ClassAnalysisResponse["exam"],
    subjects: [
      { examSubjectId: "m", subject: "MATH", code: "M", maxMarks: 100 },
      { examSubjectId: "e", subject: "ENG", code: "E", maxMarks: 100 },
    ],
    results: [
      {
        studentId: "1", admissionNumber: "1", name: "Ada Sample", gender: "FEMALE", stream: "Grade 4 East",
        subjects: [cell("M", "MATH", 62, "PRESENT", "ME1"), cell("E", "ENG", 0, "PRESENT", "BE2")],
        meanPercent: 31, meanGrade: "AE1", meanDescriptor: null, meanPoints: null, totalPoints: 0, rank: 1,
      },
      {
        studentId: "2", admissionNumber: "2", name: "Ben Sample", gender: "MALE", stream: "Grade 4 East",
        subjects: [cell("M", "MATH", null, "ABSENT", null), cell("E", "ENG", null, "EXEMPT", null)],
        meanPercent: null, meanGrade: null, meanDescriptor: null, meanPoints: null, totalPoints: 0, rank: null,
      },
    ],
    analysis: {
      learners: 2, classMean: 31, classLevel: "AE1", withoutResult: 1, levelOrder: ["ME1", "BE2"],
      subjectRanking: [{ position: 1, subject: "MATH", mean: 62, level: "ME1", counted: 1 }, { position: 2, subject: "ENG", mean: 0, level: "BE2", counted: 1 }],
      genderOverall: [{ group: "Female", learners: 1, mean: 31, difference: 0, level: "AE1" }, { group: "Male", learners: 0, mean: null, difference: null, level: null }],
      genderBySubject: [{ subject: "MATH", female: 62, male: null, class: 62 }],
      distribution: [{ group: "Female", counts: { ME1: 1 }, total: 1 }, { group: "Male", counts: {}, total: 0 }],
    },
  } as unknown as ClassAnalysisResponse;
}

describe("classAnalysisWorkbook", () => {
  it("lays out the five sheets the school keeps", async () => {
    const bytes = classAnalysisWorkbook(analysis());
    if (process.env.EDUTRACK_XLSX_OUT) writeFileSync(`${process.env.EDUTRACK_XLSX_OUT}/class-analysis.xlsx`, bytes);
    expect(await readSheetNames(Buffer.from(bytes))).toEqual(["Results", "Subject Analysis", "Gender Analysis", "PL Distribution", "PL Key"]);

    const results = await readXlsxFile(Buffer.from(bytes), { sheet: "Results" });
    expect(results[0][0]).toBe("Sample Junior School");
    const ada = results.find((r) => r[0] === "Ada Sample")!;
    // name, gender, MATH % and level, ENG % and level, total, average, level, position
    expect(ada.slice(0, 10)).toEqual(["Ada Sample", "female", 62, "ME1", 0, "BE2", 62, 31, "AE1", 1]);
    const ben = results.find((r) => r[0] === "Ben Sample")!;
    expect(ben.slice(2, 4)).toEqual(["ABS", null]);
    expect(ben.slice(4, 6)).toEqual(["EX", null]);
    expect(ben.slice(6)).toEqual([null, null, null, null]); // nothing counted: no total, no zero

    const key = await readXlsxFile(Buffer.from(bytes), { sheet: "PL Key" });
    expect(key.slice(3).map((r) => r[2])).toEqual(["Performance Level", "BE2", "BE1", "ME1"]);
  });
});

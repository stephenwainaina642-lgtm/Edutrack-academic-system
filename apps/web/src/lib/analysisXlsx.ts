import type { ClassAnalysisResponse, StudentResult } from "./types";
import { buildXlsx, columnLetters, type Cell } from "./xlsx";

const one = (v: number | null | undefined): number | null => (v === null || v === undefined ? null : Math.round(v * 10) / 10);
const num = (v: number | null | undefined): Cell => (one(v) === null ? null : { v: one(v), style: "num1" });

function countedTotal(r: StudentResult): number {
  return r.subjects.reduce((a, s) => a + (s.percent ?? 0), 0);
}

/**
 * The class analysis as an Excel workbook laid out the way schools keep it: Results, Subject
 * Analysis, Gender Analysis, PL Distribution and PL Key. Absent learners show ABS and exempt
 * subjects EX; neither is counted as zero.
 */
export function classAnalysisWorkbook(data: ClassAnalysisResponse): Uint8Array {
  const a = data.analysis;
  const title = data.school.name;
  const sub = `${data.exam.name} - ${data.exam.term} ${data.exam.year}`;

  // ---- Results: subject names span two columns (% and P.L), the way the school's sheet does.
  const head1: Cell[] = [{ v: "Student Name", style: "header" }, { v: "Gender", style: "header" }];
  const head2: Cell[] = [{ v: null, style: "header" }, { v: null, style: "header" }];
  const merges: string[] = ["A4:A5", "B4:B5"];
  data.subjects.forEach((s, i) => {
    const c = 2 + i * 2;
    head1.push({ v: s.subject, style: "header" }, { v: null, style: "header" });
    head2.push({ v: "%", style: "header" }, { v: "P.L", style: "header" });
    merges.push(`${columnLetters(c)}4:${columnLetters(c + 1)}4`);
  });
  const tail = ["Total", "Average", "P.I", "Position"];
  tail.forEach((t, i) => {
    head1.push({ v: t, style: "header" });
    head2.push({ v: null, style: "header" });
    const col = columnLetters(2 + data.subjects.length * 2 + i);
    merges.push(`${col}4:${col}5`);
  });

  const body: Cell[][] = data.results.map((r) => {
    const cells: Cell[] = [r.name, (r.gender ?? "").trim() ? String(r.gender).trim().toLowerCase() : null];
    for (const s of data.subjects) {
      const c = r.subjects.find((x) => x.code === s.code);
      if (!c || c.status === "MISSING") cells.push(null, null);
      else if (c.status === "ABSENT") cells.push({ v: "ABS", style: "muted" }, null);
      else if (c.status === "EXEMPT") cells.push({ v: "EX", style: "muted" }, null);
      else cells.push(num(c.percent), c.grade);
    }
    const has = r.meanPercent !== null;
    cells.push(has ? { v: Math.round(countedTotal(r)) } : null, has ? num(r.meanPercent) : null, r.meanGrade, r.rank);
    return cells;
  });

  const results: Cell[][] = [[{ v: title, style: "title" }], [{ v: sub, style: "subtitle" }], [], head1, head2, ...body];

  // ---- Subject analysis
  const subjectSheet: Cell[][] = [
    [{ v: "Subject Analysis", style: "title" }],
    [{ v: "Class mean per subject, ranked from the strongest to the weakest.", style: "subtitle" }],
    [],
    ["Position", "Subject", "Class Mean (%)", "P.L", "Learners counted"].map((v) => ({ v, style: "header" as const })),
    ...a.subjectRanking.map((s): Cell[] => [s.position, s.subject, num(s.mean), s.level, s.counted]),
  ];

  // ---- Gender analysis
  const genderSheet: Cell[][] = [
    [{ v: "Gender Analysis", style: "title" }],
    [{ v: "Female and male performance against the class.", style: "subtitle" }],
    [],
    ["Group", "No. of Learners", "Average (%)", "Difference from Class", "P.I"].map((v) => ({ v, style: "header" as const })),
    ...a.genderOverall.map((g): Cell[] => [g.group, g.learners, num(g.mean), num(g.difference), g.level]),
    [],
    [{ v: "By subject", style: "bold" }],
    ["Subject", "Female (%)", "Male (%)", "Class (%)"].map((v) => ({ v, style: "header" as const })),
    ...a.genderBySubject.map((s): Cell[] => [s.subject, num(s.female), num(s.male), num(s.class)]),
  ];

  // ---- Performance level distribution
  const distSheet: Cell[][] = [
    [{ v: "Performance Level Distribution", style: "title" }],
    [{ v: "Number of learners at each level, by gender.", style: "subtitle" }],
    [],
    ["Group", ...a.levelOrder, "Total"].map((v) => ({ v, style: "header" as const })),
    ...a.distribution.map((d): Cell[] => [d.group, ...a.levelOrder.map((l) => d.counts[l] ?? 0), d.total]),
  ];

  // ---- Key to the levels, lowest first
  const key = [...data.exam.scale].sort((x, y) => x.minPercent - y.minPercent);
  const keySheet: Cell[][] = [
    [{ v: "Performance Level Key", style: "title" }],
    [{ v: `Grade scale: ${data.exam.scaleName}`, style: "subtitle" }],
    [],
    ["Min Marks (%)", "Marks Range (%)", "Performance Level", "Description", "Points"].map((v) => ({ v, style: "header" as const })),
    ...key.map((k): Cell[] => [k.minPercent, `${k.minPercent}-${k.maxPercent}`, k.grade, k.descriptor, k.points]),
  ];

  return buildXlsx([
    { name: "Results", rows: results, merges, freeze: { rows: 5, cols: 2 }, widths: [26, 9, ...data.subjects.flatMap(() => [7, 6]), 8, 9, 7, 9] },
    { name: "Subject Analysis", rows: subjectSheet, widths: [10, 22, 15, 8, 16] },
    { name: "Gender Analysis", rows: genderSheet, widths: [22, 16, 14, 20, 8] },
    { name: "PL Distribution", rows: distSheet, widths: [16, ...a.levelOrder.map(() => 7), 8] },
    { name: "PL Key", rows: keySheet, widths: [14, 16, 18, 26, 8] },
  ]);
}

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { downloadBlob, safeFilename } from "./download";
import { pdfBlob } from "./pdfSafe";
import type { ClassAnalysisResponse, Letterhead, ReportForm, ReportFormsResponse, ScaleRow, StudentResult } from "./types";

type RGB = [number, number, number];
const NAVY: RGB = [20, 48, 92];
const INK: RGB = [30, 36, 48];
const GREY: RGB = [102, 112, 133];
const LINE: RGB = [194, 208, 230];
const SOFT: RGB = [232, 238, 247];
const BAR_FEMALE: RGB = [20, 48, 92];
const BAR_MALE: RGB = [200, 162, 74];
const BAR_CLASS: RGB = [120, 134, 160];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** 4 -> "4th", 22 -> "22nd", 11 -> "11th". */
export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** "2027-01-04T00:00:00.000Z" -> "4th January 2027". */
export function longDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${ordinal(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function lastY(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;
}

const fmt1 = (n: number | null | undefined) => (n === null || n === undefined ? "-" : (Math.round(n * 10) / 10).toFixed(1));
const signed1 = (n: number | null | undefined) => (n === null || n === undefined ? "-" : `${n > 0 ? "+" : ""}${(Math.round(n * 10) / 10).toFixed(1)}`);

const BAND_NAMES: Record<string, string> = {
  EE: "Exceeding Expectation",
  ME: "Meeting Expectation",
  AE: "Approaching Expectation",
  BE: "Below Expectation",
};

/** "EE1/EE2 Exceeding Expectation", one entry per band present on the scale, best first. */
export function achievementKey(scale: ScaleRow[]): string[] {
  const order: string[] = [];
  const members = new Map<string, string[]>();
  for (const b of scale) {
    const band = b.grade.slice(0, 2).toUpperCase();
    if (!BAND_NAMES[band]) continue;
    if (!members.has(band)) {
      members.set(band, []);
      order.push(band);
    }
    members.get(band)!.push(b.grade);
  }
  return order.map((band) => `${members.get(band)!.join("/")} ${BAND_NAMES[band]}`);
}

function cellPercent(c: { percent: number | null; status: string } | null): string {
  if (!c) return "-";
  if (c.status === "ABSENT") return "ABS";
  if (c.status === "EXEMPT" || c.percent === null) return "-";
  return String(c.percent);
}
function cellLevel(c: { level: string | null; status: string } | null): string {
  if (!c || c.status === "ABSENT" || c.status === "EXEMPT") return "-";
  return c.level ?? "-";
}

function letterhead(doc: jsPDF, school: Letterhead, x: number, y: number, width: number): number {
  const lines: { text: string; style: "bold" | "italic" | "normal"; size: number }[] = [];
  lines.push({ text: school.name.toUpperCase(), style: "bold", size: 15 });
  if (school.address) lines.push({ text: school.address.toUpperCase(), style: "bold", size: 9 });
  if (school.motto) lines.push({ text: `"${school.motto.toUpperCase()}"`, style: "italic", size: 9 });
  const contact = [school.email, school.phone].filter(Boolean).join("   |   ");
  if (contact) lines.push({ text: contact, style: "normal", size: 8.5 });
  const height = 6 + lines.length * 5.2;
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.5);
  doc.rect(x, y, width, height);
  let ty = y + 7.2;
  for (const l of lines) {
    doc.setFont("helvetica", l.style);
    doc.setFontSize(l.size);
    doc.setTextColor(...(l.style === "bold" && l.size > 12 ? NAVY : INK));
    doc.text(l.text, x + width / 2, ty, { align: "center", maxWidth: width - 6 });
    ty += l.size > 12 ? 6 : 5;
  }
  return y + height;
}

function drawForm(doc: jsPDF, data: ReportFormsResponse, f: ReportForm) {
  const w = doc.internal.pageSize.getWidth();
  const m = 12;
  const cw = w - m * 2;
  let y = letterhead(doc, data.school, m, 10, cw) + 3;

  doc.setFillColor(...NAVY);
  doc.rect(m, y, cw, 7.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text("LEARNER'S REPORT FORM \u2013 CBE", w / 2, y + 5.3, { align: "center" });
  y += 11.5;

  doc.setTextColor(...INK);
  doc.setFontSize(10.5);
  doc.setFont("helvetica", "bold");
  doc.text("Learner's Name:", m, y);
  doc.text(f.name.toUpperCase(), m + 32, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  const ids = [`Adm No: ${f.admissionNumber}`, f.upi ? `UPI: ${f.upi}` : ""].filter(Boolean).join("    ");
  doc.text(ids, w - m, y, { align: "right" });
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: m, right: m },
    head: [["GRADE", "TERM", "YEAR"]],
    body: [[`${f.grade}${f.stream ? ` ${f.stream}` : ""}`, data.term.word, data.term.year]],
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 1.4, halign: "center", textColor: INK, lineColor: LINE },
    headStyles: { fillColor: SOFT, textColor: NAVY, fontStyle: "bold" },
    bodyStyles: { fontStyle: "bold" },
  });
  y = lastY(doc) + 3.5;

  // Points scale, four to a row
  const scaleCells = data.scale.map((b) => `${b.points ?? "-"} = ${b.minPercent}-${b.maxPercent} (${b.grade})`);
  const perRow = 4;
  const scaleRows: string[][] = [];
  for (let i = 0; i < scaleCells.length; i += perRow) {
    const row = scaleCells.slice(i, i + perRow);
    while (row.length < perRow) row.push("");
    scaleRows.push(row);
  }
  autoTable(doc, {
    startY: y,
    margin: { left: m, right: m },
    head: [[{ content: "POINTS SCALE", colSpan: perRow, styles: { halign: "left" } }]],
    body: scaleRows,
    theme: "plain",
    styles: { fontSize: 8, cellPadding: 0.9, textColor: INK },
    headStyles: { fontStyle: "bold", textColor: NAVY, fontSize: 8.5, cellPadding: 0.9 },
  });
  y = lastY(doc) + 2;

  const key = achievementKey(data.scale);
  if (key.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: m, right: m },
      head: [[{ content: "ACHIEVEMENT KEY", colSpan: key.length, styles: { halign: "left" } }]],
      body: [key],
      theme: "plain",
      styles: { fontSize: 7.6, cellPadding: 0.9, textColor: INK },
      headStyles: { fontStyle: "bold", textColor: NAVY, fontSize: 8.5, cellPadding: 0.9 },
    });
    y = lastY(doc) + 3;
  }

  // Learning areas, mid-term and end-term side by side
  const hasMid = !!data.examNames.mid;
  autoTable(doc, {
    startY: y,
    margin: { left: m, right: m },
    head: [
      [
        { content: "LEARNING AREA", rowSpan: 2, styles: { halign: "left", valign: "middle" } },
        { content: "MID-TERM ASSESSMENT", colSpan: 2 },
        { content: "END-TERM ASSESSMENT", colSpan: 2 },
        { content: "REMARKS", rowSpan: 2, styles: { halign: "left", valign: "middle" } },
      ],
      ["%", "P.I", "%", "P.I"],
    ],
    body: f.rows.map((r) => [
      r.learningArea,
      hasMid ? cellPercent(r.mid) : "-",
      hasMid ? cellLevel(r.mid) : "-",
      cellPercent(r.end),
      cellLevel(r.end),
      r.remark,
    ]),
    theme: "grid",
    styles: { fontSize: 8.4, cellPadding: 1.25, textColor: INK, lineColor: LINE, valign: "middle" },
    headStyles: { fillColor: NAVY, textColor: 255, halign: "center", fontSize: 8, cellPadding: 1.1 },
    columnStyles: {
      0: { cellWidth: 44, fontStyle: "bold" },
      1: { cellWidth: 13, halign: "center" },
      2: { cellWidth: 13, halign: "center" },
      3: { cellWidth: 13, halign: "center", fontStyle: "bold" },
      4: { cellWidth: 13, halign: "center", fontStyle: "bold" },
    },
  });
  y = lastY(doc) + 3;

  // Totals
  const t = f.totals;
  const totalsHead = ["END-TERM TOTAL", "END-TERM AVERAGE", "OVERALL P.I", "POINTS"];
  const totalsBody = [String(t.total), fmt1(t.average), t.overallLevel ?? "-", t.points === null ? "-" : String(t.points)];
  if (t.position !== null) {
    totalsHead.push("POSITION");
    totalsBody.push(`${t.position} / ${data.outOf}`);
  }
  autoTable(doc, {
    startY: y,
    margin: { left: m, right: m },
    head: [totalsHead],
    body: [totalsBody],
    theme: "grid",
    styles: { fontSize: 9.5, cellPadding: 1.5, halign: "center", textColor: INK, lineColor: LINE },
    headStyles: { fillColor: SOFT, textColor: NAVY, fontStyle: "bold", fontSize: 8 },
    bodyStyles: { fontStyle: "bold" },
  });
  y = lastY(doc) + 3.5;

  // Facilitator's remarks
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...NAVY);
  doc.text("FACILITATOR'S REMARKS", m, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  const remark = doc.splitTextToSize(f.facilitatorRemark || " ", cw - 4) as string[];
  const boxH = Math.max(13, remark.length * 4.4 + 4);
  doc.setDrawColor(...LINE);
  doc.rect(m, y + 1.5, cw, boxH);
  doc.text(remark, m + 2, y + 6);
  y += boxH + 4.5;

  if (f.attendance && f.attendance.daysPresent !== null) {
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.text("Attendance:", m, y);
    doc.setFont("helvetica", "normal");
    doc.text(`${f.attendance.daysPresent} of ${f.attendance.daysOpen} days`, m + 22, y);
    y += 6;
  }

  const sign = (label: string, value = "") => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(...INK);
    doc.text(`${label}:`, m, y);
    doc.setDrawColor(...GREY);
    doc.setLineWidth(0.2);
    doc.line(m + 38, y + 0.6, w - m, y + 0.6);
    if (value) {
      doc.setFont("helvetica", "normal");
      doc.text(value, m + 40, y - 0.6);
    }
    y += 8.5;
  };
  if (f.headTeacherRemark) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...NAVY);
    doc.text("HEADTEACHER'S REMARKS", m, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    const hr = doc.splitTextToSize(f.headTeacherRemark, cw) as string[];
    doc.text(hr, m, y + 4.5);
    y += 4.5 + hr.length * 4.4 + 2;
  }
  sign("Signature");
  sign("Headteacher", data.school.principalName ?? "");

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...INK);
  const opening = data.opening ? longDate(data.opening) : "To be announced";
  doc.text(`Opening date: ${opening}`, m, y);
  doc.text(`Closing date: ${longDate(data.closing)}`, w / 2 + 8, y);
  y += 8.5;
  sign("Parent/Guardian");
}

/** One page per learner, laid out like the school's printed CBE report form. */
export function downloadReportForms(data: ReportFormsResponse, forms: ReportForm[], label: string) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  forms.forEach((f, i) => {
    if (i > 0) doc.addPage();
    drawForm(doc, data, f);
  });
  const base = forms.length === 1 ? `${forms[0].name} report form` : `${label} report forms ${data.term.name} ${data.term.year}`;
  downloadBlob(`${safeFilename(base)}.pdf`, pdfBlob(doc, "Report form"));
}

// ---- Class analysis ---------------------------------------------------------------------------------

function pageHeader(doc: jsPDF, school: Letterhead, title: string, subtitle: string): number {
  const w = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...NAVY);
  doc.text(school.name.toUpperCase(), w / 2, 13, { align: "center" });
  doc.setFontSize(10.5);
  doc.setTextColor(...INK);
  doc.text(subtitle, w / 2, 19, { align: "center" });
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.5);
  doc.line(12, 22, w - 12, 22);
  doc.setFontSize(11);
  doc.setTextColor(...NAVY);
  doc.text(title, 12, 29);
  return 32;
}

function gender1(g: string | null | undefined): string {
  const c = (g ?? "").trim().charAt(0).toUpperCase();
  return c === "F" ? "F" : c === "M" ? "M" : "-";
}

function countedTotal(r: StudentResult): number {
  return r.subjects.reduce((a, s) => a + (s.percent ?? 0), 0);
}

interface Bar {
  label: string;
  value: number | null;
  color: RGB;
}

/** A plain horizontal bar chart, 0 to 100, drawn with rectangles so it prints sharply. */
function barChart(doc: jsPDF, x: number, y: number, width: number, bars: Bar[], legend?: { label: string; color: RGB }[]): number {
  const labelW = 34;
  const rowH = 7;
  const plotW = width - labelW - 14;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.15);
  for (const t of [0, 25, 50, 75, 100]) {
    const gx = x + labelW + (plotW * t) / 100;
    doc.line(gx, y, gx, y + bars.length * rowH);
    doc.setTextColor(...GREY);
    doc.text(String(t), gx, y + bars.length * rowH + 3.5, { align: "center" });
  }
  bars.forEach((b, i) => {
    const by = y + i * rowH;
    doc.setTextColor(...INK);
    doc.text(b.label, x + labelW - 2, by + 4.6, { align: "right", maxWidth: labelW - 3 });
    const v = Math.max(0, Math.min(100, b.value ?? 0));
    doc.setFillColor(...b.color);
    if (v > 0) doc.rect(x + labelW, by + 1.3, (plotW * v) / 100, 4.4, "F");
    doc.setTextColor(...INK);
    doc.text(b.value === null ? "-" : fmt1(b.value), x + labelW + (plotW * v) / 100 + 1.5, by + 4.6);
  });
  let end = y + bars.length * rowH + 6;
  if (legend) {
    let lx = x + labelW;
    for (const l of legend) {
      doc.setFillColor(...l.color);
      doc.rect(lx, end, 3, 3, "F");
      doc.setTextColor(...INK);
      doc.text(l.label, lx + 4.5, end + 2.6);
      lx += 30;
    }
    end += 6;
  }
  return end;
}

/**
 * Class analysis in the layout schools already use: the results table, subjects ranked by class
 * mean, gender analysis overall and by subject (with charts), and the performance-level spread.
 */
export function downloadClassAnalysis(data: ClassAnalysisResponse, label: string) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const w = doc.internal.pageSize.getWidth();
  const a = data.analysis;
  const ranked = data.exam.rankingPolicy !== "NONE";
  const subtitle = `${data.exam.name} ${data.exam.term}, ${data.exam.year}${label ? `  |  ${label}` : ""}`;
  const margin = { left: 12, right: 12 };

  // 1. Results
  let y = pageHeader(doc, data.school, "Learner results", subtitle);
  const head1: (string | { content: string; colSpan?: number; rowSpan?: number })[] = [
    { content: "#", rowSpan: 2 },
    { content: "Learner", rowSpan: 2 },
    { content: "Sex", rowSpan: 2 },
    ...data.subjects.map((s) => ({ content: s.subject, colSpan: 2 })),
    { content: "Total", rowSpan: 2 },
    { content: "Avg", rowSpan: 2 },
    { content: "P.I", rowSpan: 2 },
  ];
  if (ranked) head1.push({ content: "Rank", rowSpan: 2 });
  const head2 = data.subjects.flatMap(() => ["%", "P.L"]);
  const ordered = [...data.results].sort((x, z) => (x.rank ?? 1e9) - (z.rank ?? 1e9) || x.name.localeCompare(z.name));
  autoTable(doc, {
    startY: y,
    margin,
    head: [head1, head2],
    body: ordered.map((r, i) => [
      String(i + 1),
      r.name,
      gender1(r.gender),
      ...data.subjects.flatMap((s) => {
        const c = r.subjects.find((x) => x.code === s.code);
        if (!c) return ["-", "-"];
        if (c.status === "ABSENT") return ["ABS", ""];
        if (c.status === "EXEMPT") return ["-", ""];
        return [c.percent === null ? "-" : String(c.percent), c.grade ?? ""];
      }),
      r.meanPercent === null ? "-" : String(Math.round(countedTotal(r))),
      fmt1(r.meanPercent),
      r.meanGrade ?? "-",
      ...(ranked ? [r.rank === null ? "-" : String(r.rank)] : []),
    ]),
    theme: "grid",
    styles: { fontSize: 6.4, cellPadding: 0.8, textColor: INK, lineColor: LINE, halign: "center", valign: "middle" },
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 6.4, cellPadding: 0.8 },
    columnStyles: { 1: { halign: "left", cellWidth: 36 } },
    didDrawPage: () => {
      // Repeat the heading on long classes.
    },
  });

  // 2. Subject analysis
  doc.addPage();
  y = pageHeader(doc, data.school, "Subject analysis (ranked from best to weakest performance)", subtitle);
  autoTable(doc, {
    startY: y,
    margin,
    head: [["Position", "Subject", "Class mean (%)", "P.L", "Learners counted"]],
    body: a.subjectRanking.map((s) => [String(s.position), s.subject, fmt1(s.mean), s.level ?? "-", String(s.counted)]),
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 1.6, textColor: INK, lineColor: LINE, halign: "center" },
    headStyles: { fillColor: NAVY, textColor: 255 },
    columnStyles: { 1: { halign: "left" } },
    tableWidth: 170,
  });
  y = lastY(doc) + 5;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  doc.text("Absent, exempt and missing marks are not counted in any average. A real score of 0 is counted.", 12, y);

  // 3. Gender analysis
  doc.addPage();
  y = pageHeader(doc, data.school, "Gender analysis: overall average compared with the class average", subtitle);
  autoTable(doc, {
    startY: y,
    margin,
    head: [["Group", "No. of learners", "Average (%)", "Difference from class average", "P.I"]],
    body: a.genderOverall.map((g) => [g.group, String(g.learners), fmt1(g.mean), signed1(g.difference), g.level ?? "-"]),
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 1.6, textColor: INK, lineColor: LINE, halign: "center" },
    headStyles: { fillColor: NAVY, textColor: 255 },
    columnStyles: { 0: { halign: "left" } },
    tableWidth: 190,
  });
  y = lastY(doc) + 8;
  const overallBars: Bar[] = a.genderOverall.map((g) => ({
    label: g.group,
    value: g.mean,
    color: g.group === "Female" ? BAR_FEMALE : g.group === "Male" ? BAR_MALE : BAR_CLASS,
  }));
  barChart(doc, 12, y, 170, overallBars);

  // 4. Gender by subject
  doc.addPage();
  y = pageHeader(doc, data.school, "Gender analysis: average mark per subject (subjects in ranked order)", subtitle);
  autoTable(doc, {
    startY: y,
    margin,
    head: [["Subject", "Female (%)", "Male (%)", "Class average (%)", "Female - Class", "Male - Class"]],
    body: a.genderBySubject.map((s) => [s.subject, fmt1(s.female), fmt1(s.male), fmt1(s.class), signed1(s.femaleDifference), signed1(s.maleDifference)]),
    theme: "grid",
    styles: { fontSize: 8.4, cellPadding: 1.3, textColor: INK, lineColor: LINE, halign: "center" },
    headStyles: { fillColor: NAVY, textColor: 255 },
    columnStyles: { 0: { halign: "left" } },
    tableWidth: 150,
  });
  // Chart to the right of the table, where a landscape page has room
  const bars: Bar[] = a.genderBySubject.flatMap((s) => [
    { label: s.subject, value: s.female, color: BAR_FEMALE },
    { label: "", value: s.male, color: BAR_MALE },
  ]);
  const cx = 12 + 150 + 8;
  barChart(doc, cx, y, w - cx - 12, bars.slice(0, 28), [
    { label: "Female", color: BAR_FEMALE },
    { label: "Male", color: BAR_MALE },
  ]);

  // 5. Performance level distribution
  doc.addPage();
  y = pageHeader(doc, data.school, "Performance level distribution (overall P.I)", subtitle);
  const levels = a.levelOrder;
  autoTable(doc, {
    startY: y,
    margin,
    head: [["Number of learners", ...levels, "Total"]],
    body: a.distribution.map((d) => [d.group, ...levels.map((l) => String(d.counts[l] ?? 0)), String(d.total)]),
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 1.6, textColor: INK, lineColor: LINE, halign: "center" },
    headStyles: { fillColor: NAVY, textColor: 255 },
    columnStyles: { 0: { halign: "left" } },
  });
  y = lastY(doc) + 6;
  autoTable(doc, {
    startY: y,
    margin,
    head: [["Percentage of learners in the group", ...levels, "Total"]],
    body: a.distribution.map((d) => [d.group, ...levels.map((l) => `${Math.round((d.percents[l] ?? 0) * 1000) / 10}%`), d.total === 0 ? "-" : "100%"]),
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 1.6, textColor: INK, lineColor: LINE, halign: "center" },
    headStyles: { fillColor: NAVY, textColor: 255 },
    columnStyles: { 0: { halign: "left" } },
  });
  y = lastY(doc) + 8;

  // Level key
  autoTable(doc, {
    startY: y,
    margin,
    head: [["Level", "Marks", "Description", "Points"]],
    body: data.exam.scale.map((b) => [b.grade, `${b.minPercent}-${b.maxPercent}`, b.descriptor ?? "", b.points === null ? "" : String(b.points)]),
    theme: "grid",
    styles: { fontSize: 8.2, cellPadding: 1.1, textColor: INK, lineColor: LINE, halign: "center" },
    headStyles: { fillColor: SOFT, textColor: NAVY },
    columnStyles: { 2: { halign: "left" } },
    tableWidth: 150,
  });

  downloadBlob(`${safeFilename(`${label || "Class"} analysis ${data.exam.name}`)}.pdf`, pdfBlob(doc, "Class analysis"));
}

/** The same figures as a CSV, one section after another, for schools that want them in a spreadsheet. */
export function classAnalysisCsv(data: ClassAnalysisResponse): string {
  const a = data.analysis;
  const q = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const line = (cells: (string | number | null)[]) => cells.map(q).join(",");
  const out: string[] = [];
  out.push(line([`${data.school.name} - ${data.exam.name} ${data.exam.term} ${data.exam.year}`]), "");
  out.push(line(["Learner results"]));
  out.push(line(["Learner", "Sex", ...data.subjects.flatMap((s) => [`${s.subject} %`, `${s.subject} P.L`]), "Total", "Average", "P.I", "Rank"]));
  for (const r of data.results) {
    out.push(
      line([
        r.name,
        gender1(r.gender),
        ...data.subjects.flatMap((s) => {
          const c = r.subjects.find((x) => x.code === s.code);
          return [c?.percent ?? "", c?.grade ?? ""];
        }),
        r.meanPercent === null ? "" : Math.round(countedTotal(r)),
        r.meanPercent === null ? "" : Math.round(r.meanPercent * 10) / 10,
        r.meanGrade ?? "",
        r.rank ?? "",
      ]),
    );
  }
  out.push("", line(["Subject analysis"]), line(["Position", "Subject", "Class mean (%)", "P.L", "Learners counted"]));
  for (const s of a.subjectRanking) out.push(line([s.position, s.subject, s.mean === null ? "" : Math.round(s.mean * 10) / 10, s.level, s.counted]));
  out.push("", line(["Gender analysis"]), line(["Group", "Learners", "Average (%)", "Difference from class", "P.I"]));
  for (const g of a.genderOverall) out.push(line([g.group, g.learners, g.mean === null ? "" : Math.round(g.mean * 10) / 10, g.difference === null ? "" : Math.round(g.difference * 10) / 10, g.level]));
  out.push("", line(["Gender by subject"]), line(["Subject", "Female (%)", "Male (%)", "Class (%)"]));
  for (const s of a.genderBySubject) out.push(line([s.subject, s.female === null ? "" : Math.round(s.female * 10) / 10, s.male === null ? "" : Math.round(s.male * 10) / 10, s.class === null ? "" : Math.round(s.class * 10) / 10]));
  out.push("", line(["Performance level distribution"]), line(["Group", ...a.levelOrder, "Total"]));
  for (const d of a.distribution) out.push(line([d.group, ...a.levelOrder.map((l) => d.counts[l] ?? 0), d.total]));
  return out.join("\r\n");
}

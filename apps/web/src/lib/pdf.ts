import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { downloadBlob, safeFilename } from "./download";
import { pdfBlob } from "./pdfSafe";
import type { CardRecord, ReportCardsResponse, StudentRecord, StudentResult, SubjectCell, TermReportResponse, TermStudentResult } from "./types";

const GREEN: [number, number, number] = [20, 48, 92];
const GREY: [number, number, number] = [102, 112, 133];

function cellText(c: SubjectCell, key: "score" | "percent" | "grade" | "points" | "rank"): string {
  if (c.status === "ABSENT") return key === "score" ? "ABS" : "";
  if (c.status === "EXEMPT") return key === "score" ? "EX" : "";
  if (c.status === "MISSING" || c.percent === null) return key === "score" ? "-" : "";
  const v = c[key];
  if (v === null || v === undefined) return "";
  return String(v);
}

function remark(mean: number | null): string {
  if (mean === null) return "No marks have been recorded yet.";
  if (mean >= 75) return "Excellent performance. Keep up the consistent effort.";
  if (mean >= 60) return "Good performance. With more focus, higher results are within reach.";
  if (mean >= 50) return "Satisfactory performance. More effort is needed to improve further.";
  if (mean >= 35) return "Below expectation. Extra revision and support are recommended.";
  return "Performance needs urgent attention. Please meet the class teacher to agree on a support plan.";
}

function lastY(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;
}

/** "Attendance: 58 of 62 days" when the class teacher has recorded it; nothing otherwise. */
function attendanceRow(rec: CardRecord | undefined): string[][] {
  if (!rec || rec.daysOpen === null || rec.daysPresent === null) return [];
  return [["Attendance", `${rec.daysPresent} of ${rec.daysOpen} days`]];
}

/**
 * The remark lines at the foot of a card. A saved remark is printed on its line, wrapped if long;
 * with none saved the line stays blank to be written by hand. Returns the next free y.
 */
function drawRemarks(doc: jsPDF, startY: number, margin: number, w: number, remarks: [string, string][]): number {
  let y = startY;
  const textW = w - margin * 2 - 42;
  for (const [label, comment] of remarks) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...GREY);
    doc.text(`${label}:`, margin, y);
    if (comment.trim() === "") {
      doc.line(margin + 42, y, w - margin, y);
      y += 11;
    } else {
      doc.setTextColor(30, 36, 48);
      const lines = doc.splitTextToSize(comment.trim(), textW) as string[];
      // A long remark that would run into the footer moves to a fresh page rather than being cut short.
      if (y + lines.length * 4.8 > doc.internal.pageSize.getHeight() - 30) {
        doc.addPage();
        y = 22;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        doc.setTextColor(...GREY);
        doc.text(`${label} (continued):`, margin, y);
      }
      doc.setTextColor(30, 36, 48);
      doc.text(lines, margin + 42, y);
      doc.setTextColor(...GREY);
      y += Math.max(11, lines.length * 4.8 + 4);
    }
  }
  return y;
}

function drawCard(doc: jsPDF, data: ReportCardsResponse, s: StudentResult) {
  const cbc = data.exam.curriculum === "CBC_CBE";
  const ranked = data.exam.rankingPolicy !== "NONE";
  const outOf = data.results.filter((r) => r.rank !== null).length;
  const w = doc.internal.pageSize.getWidth();
  const margin = 14;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(...GREEN);
  doc.text(data.school.name.toUpperCase(), w / 2, 18, { align: "center" });
  doc.setFontSize(11);
  doc.setTextColor(30, 36, 48);
  doc.text(cbc ? "LEARNER PROGRESS REPORT" : "STUDENT REPORT CARD", w / 2, 25, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...GREY);
  doc.text(`${data.exam.name} · ${data.exam.term} ${data.exam.year}`, w / 2, 31, { align: "center" });
  doc.setDrawColor(...GREEN);
  doc.setLineWidth(0.6);
  doc.line(margin, 35, w - margin, 35);

  doc.setTextColor(30, 36, 48);
  doc.setFontSize(10.5);
  const rec = data.records?.[s.studentId];
  const left = [
    ["Name", s.name],
    ["Admission no", s.admissionNumber],
    ["Class", s.stream],
    ...attendanceRow(rec),
  ];
  const best7 = data.exam.meanRule === "BEST_SEVEN";
  const right: string[][] = [["Mean score", s.meanPercent === null ? "-" : `${s.meanPercent}%`]];
  right.push([cbc ? "Overall level" : "Mean grade", s.meanGrade ?? "-"]);
  if (best7) right.push(["Mean points", s.meanPoints === null || s.meanPoints === undefined ? "-" : s.meanPoints.toFixed(2)]);
  if (!cbc) right.push([best7 ? "Points (best 7)" : "Total points", String(s.totalPoints)]);
  if (ranked) right.push(["Position", s.rank === null ? "-" : `${s.rank} out of ${outOf}`]);
  left.forEach(([k, v], i) => {
    doc.setFont("helvetica", "bold");
    doc.text(`${k}:`, margin, 43 + i * 6);
    doc.setFont("helvetica", "normal");
    doc.text(v, margin + 30, 43 + i * 6);
  });
  right.forEach(([k, v], i) => {
    doc.setFont("helvetica", "bold");
    doc.text(`${k}:`, w / 2 + 8, 43 + i * 6);
    doc.setFont("helvetica", "normal");
    doc.text(v, w / 2 + 42, 43 + i * 6);
  });

  const means = new Map(data.classMeans.map((m) => [m.code, m.mean]));
  const head = cbc
    ? [["Learning area", "Score", "%", "Level", "Descriptor", "Class mean %"]]
    : [["Subject", "Score", "%", "Grade", "Points", ...(ranked ? ["Position"] : []), "Class mean %"]];
  const body = s.subjects.map((c) => {
    const mean = means.get(c.code);
    const cm = mean === null || mean === undefined ? "" : mean.toFixed(1);
    const score = c.status === "PRESENT" ? `${cellText(c, "score")}/${c.maxMarks}` : cellText(c, "score");
    const name = best7 && c.counted ? `${c.subject} *` : c.subject;
    return cbc
      ? [c.subject, score, cellText(c, "percent"), cellText(c, "grade"), c.descriptor ?? "", cm]
      : [name, score, cellText(c, "percent"), cellText(c, "grade"), cellText(c, "points"), ...(ranked ? [cellText(c, "rank")] : []), cm];
  });

  autoTable(doc, {
    startY: 43 + Math.max(left.length, right.length) * 6 + 4,
    head,
    body,
    theme: "grid",
    styles: { fontSize: 9.5, cellPadding: 2.2, textColor: [30, 36, 48] },
    headStyles: { fillColor: GREEN, textColor: 255 },
    columnStyles: cbc ? { 4: { cellWidth: 52 } } : {},
    margin: { left: margin, right: margin },
  });

  let y = lastY(doc) + 8;
  if (best7) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...GREY);
    const note = doc.splitTextToSize(
      s.bestSeven && !s.bestSeven.complete
        ? `* Counts towards the mean grade, which is worked out from the best seven subjects. Only ${s.bestSeven.count} subjects could be counted for this learner.`
        : "* Counts towards the mean grade, which is worked out from the best seven subjects.",
      w - margin * 2,
    ) as string[];
    doc.text(note, margin, y - 2);
    y += note.length * 3.6;
    doc.setTextColor(30, 36, 48);
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Performance summary", margin, y);
  doc.setFont("helvetica", "normal");
  const lines = doc.splitTextToSize(remark(s.meanPercent), w - margin * 2) as string[];
  doc.text(lines, margin, y + 5.5);
  y += 5.5 + lines.length * 5 + 8;

  doc.setTextColor(...GREY);
  y = drawRemarks(doc, y, margin, w, [
    ["Class teacher's remarks", rec?.classTeacherComment ?? ""],
    ["Principal's remarks", rec?.headTeacherComment ?? ""],
  ]);
  doc.text("Signature:", margin, y);
  doc.line(margin + 20, y, margin + 80, y);
  doc.text("Date:", w / 2 + 8, y);
  doc.line(w / 2 + 20, y, w - margin, y);

  doc.setFontSize(8);
  doc.text(
    `Absent learners show ABS and exempt subjects show EX; neither is counted as zero. Generated by EduTrack on ${new Date().toLocaleDateString("en-GB")}.`,
    w / 2,
    doc.internal.pageSize.getHeight() - 10,
    { align: "center" },
  );
}

/** One page per learner. Pass a single learner for one card, or the whole list for a class. */
export function downloadReportCards(data: ReportCardsResponse, students: StudentResult[], label: string) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  students.forEach((s, i) => {
    if (i > 0) doc.addPage();
    drawCard(doc, data, s);
  });
  const base = students.length === 1 ? `${students[0].name} ${data.exam.name}` : `${label} report cards ${data.exam.name}`;
  downloadBlob(`${safeFilename(base)}.pdf`, pdfBlob(doc, "Report"));
}

/** Class list with every learner's results, followed by subject analysis. */
export function downloadExamSummary(data: ReportCardsResponse, label: string) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const cbc = data.exam.curriculum === "CBC_CBE";
  const ranked = data.exam.rankingPolicy !== "NONE";
  const w = doc.internal.pageSize.getWidth();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...GREEN);
  doc.text(data.school.name, 14, 15);
  doc.setFontSize(11);
  doc.setTextColor(30, 36, 48);
  doc.text(`${data.exam.name} - ${label}`, 14, 22);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...GREY);
  const sum = data.summary;
  doc.text(
    `${data.exam.term} ${data.exam.year} · ${sum.count} learners with results · mean ${sum.mean === null ? "-" : sum.mean.toFixed(1)}% · highest ${sum.highest === null ? "-" : sum.highest.toFixed(1)}% · lowest ${sum.lowest === null ? "-" : sum.lowest.toFixed(1)}%`,
    14,
    28,
  );

  const head = [
    [
      ...(ranked ? ["Pos"] : []),
      "Adm",
      "Name",
      ...data.subjects.map((s) => s.code),
      "Mean %",
      cbc ? "Level" : "Grade",
      ...(cbc ? [] : ["Pts"]),
    ],
  ];
  const body = data.results.map((r) => [
    ...(ranked ? [r.rank === null ? "" : String(r.rank)] : []),
    r.admissionNumber,
    r.name,
    ...r.subjects.map((c) => (c.status === "PRESENT" && c.percent !== null ? `${c.percent} ${c.grade ?? ""}`.trim() : cellText(c, "score"))),
    r.meanPercent === null ? "" : String(r.meanPercent),
    r.meanGrade ?? "",
    ...(cbc ? [] : [String(r.totalPoints)]),
  ]);

  autoTable(doc, {
    startY: 32,
    head,
    body,
    theme: "grid",
    styles: { fontSize: 7.5, cellPadding: 1.4, textColor: [30, 36, 48] },
    headStyles: { fillColor: GREEN, textColor: 255 },
    margin: { left: 14, right: 14 },
  });

  doc.addPage();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(30, 36, 48);
  doc.text("Subject analysis", 14, 16);
  autoTable(doc, {
    startY: 21,
    head: [["Subject", "Learners", "Mean %", "Highest %", "Lowest %", "Pass rate", "Absent", "Exempt", "Missing"]],
    body: data.classMeans.map((m) => [
      `${m.code} ${m.subject}`,
      String(m.count),
      m.mean === null ? "" : m.mean.toFixed(1),
      m.highest === null ? "" : m.highest.toFixed(1),
      m.lowest === null ? "" : m.lowest.toFixed(1),
      m.passRate === null ? "" : `${Math.round(m.passRate * 100)}%`,
      String(m.absent),
      String(m.exempt),
      String(m.missing),
    ]),
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 2 },
    headStyles: { fillColor: GREEN, textColor: 255 },
    margin: { left: 14, right: 14 },
    tableWidth: w - 28,
  });
  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  doc.text("Pass rate counts learners at or above 50%. ABS = absent, EX = exempt, - = not entered.", 14, lastY(doc) + 7);

  downloadBlob(`${safeFilename(`${label} summary ${data.exam.name}`)}.pdf`, pdfBlob(doc, "Report"));
}

/** Every published exam for one learner, with a simple chart of the mean score over time. */
export function downloadStudentRecord(rec: StudentRecord) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const w = doc.internal.pageSize.getWidth();
  const margin = 14;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...GREEN);
  doc.text(rec.school.name.toUpperCase(), w / 2, 16, { align: "center" });
  doc.setFontSize(11);
  doc.setTextColor(30, 36, 48);
  doc.text("ACADEMIC RECORD", w / 2, 22.5, { align: "center" });
  doc.setDrawColor(...GREEN);
  doc.setLineWidth(0.6);
  doc.line(margin, 26, w - margin, 26);

  doc.setFontSize(10.5);
  const info: [string, string][] = [
    ["Name", rec.student.name],
    ["Admission no", rec.student.admissionNumber],
    ["Current class", rec.student.stream],
  ];
  info.forEach(([k, v], i) => {
    doc.setFont("helvetica", "bold");
    doc.text(`${k}:`, margin + i * 90, 33);
    doc.setFont("helvetica", "normal");
    doc.text(v, margin + i * 90 + (k === "Admission no" ? 28 : k === "Name" ? 14 : 30), 33);
  });

  if (rec.exams.length === 0) {
    doc.setTextColor(...GREY);
    doc.text("No published results yet.", margin, 48);
    downloadBlob(`${safeFilename(`${rec.student.name} academic record`)}.pdf`, pdfBlob(doc, "Report"));
    return;
  }

  const subjects = new Map<string, string>();
  rec.exams.forEach((e) => e.subjects.forEach((s) => subjects.set(s.code, s.subject)));
  const codes = [...subjects.keys()].sort();
  const anyKcse = rec.exams.some((e) => e.curriculum === "KCSE_844");

  const text = (e: StudentRecord["exams"][number], code: string) => {
    const c = e.subjects.find((x) => x.code === code);
    if (!c) return "";
    if (c.status === "ABSENT") return "ABS";
    if (c.status === "EXEMPT") return "EX";
    if (c.percent === null) return "-";
    return `${c.percent}${c.grade ? ` ${c.grade}` : ""}`;
  };

  autoTable(doc, {
    startY: 38,
    head: [["Exam", "Term", ...codes, "Mean %", "Grade", ...(anyKcse ? ["Pts"] : [])]],
    body: rec.exams.map((e) => [
      e.name,
      `${e.term} ${e.year}`,
      ...codes.map((c) => text(e, c)),
      e.meanPercent === null ? "" : String(e.meanPercent),
      e.meanGrade ?? "",
      ...(anyKcse ? [e.curriculum === "KCSE_844" ? String(e.totalPoints) : ""] : []),
    ]),
    theme: "grid",
    styles: { fontSize: 8.5, cellPadding: 1.8, textColor: [30, 36, 48] },
    headStyles: { fillColor: GREEN, textColor: 255 },
    margin: { left: margin, right: margin },
  });

  let y = lastY(doc) + 5;
  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  const legend = codes.map((c) => `${c} ${subjects.get(c)}`).join("   ·   ");
  const legendLines = doc.splitTextToSize(legend, w - margin * 2) as string[];
  doc.text(legendLines, margin, y);
  y += legendLines.length * 4 + 6;

  // Mean score over time: one bar per exam, scaled 0-100%.
  const chartH = 42;
  const pageH = doc.internal.pageSize.getHeight();
  if (y + chartH + 24 > pageH) {
    doc.addPage();
    y = 20;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(30, 36, 48);
  doc.text("Mean score by exam", margin, y);
  const top = y + 5;
  doc.setDrawColor(210, 214, 220);
  doc.setLineWidth(0.2);
  doc.line(margin, top + chartH, w - margin, top + chartH);
  const slot = Math.min(36, (w - margin * 2) / rec.exams.length);
  rec.exams.forEach((e, i) => {
    const x = margin + i * slot + slot * 0.2;
    const bw = slot * 0.6;
    const v = e.meanPercent ?? 0;
    const h = (Math.max(0, Math.min(100, v)) / 100) * chartH;
    doc.setFillColor(...GREEN);
    if (e.meanPercent !== null) doc.rect(x, top + chartH - h, bw, h, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(30, 36, 48);
    doc.text(e.meanPercent === null ? "-" : `${e.meanPercent}%`, x + bw / 2, top + chartH - h - 1.5, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...GREY);
    doc.text(doc.splitTextToSize(e.name, slot - 2) as string[], x + bw / 2, top + chartH + 4, { align: "center" });
  });

  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  doc.text(
    `Published and closed exams only. ABS = absent, EX = exempt, - = not entered; none is counted as zero. Generated by EduTrack on ${new Date().toLocaleDateString("en-GB")}.`,
    w / 2,
    pageH - 8,
    { align: "center" },
  );
  downloadBlob(`${safeFilename(`${rec.student.name} academic record`)}.pdf`, pdfBlob(doc, "Report"));
}


function drawTermCard(doc: jsPDF, data: TermReportResponse, s: TermStudentResult) {
  const cbc = data.curriculum === "CBC_CBE";
  const ranked = data.rankingPolicy !== "NONE";
  const outOf = data.results.filter((r) => r.rank !== null).length;
  const w = doc.internal.pageSize.getWidth();
  const margin = 14;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(...GREEN);
  doc.text(data.school.name.toUpperCase(), w / 2, 18, { align: "center" });
  doc.setFontSize(11);
  doc.setTextColor(30, 36, 48);
  doc.text(cbc ? "TERM PROGRESS REPORT" : "TERM REPORT CARD", w / 2, 25, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(...GREY);
  doc.text(`${data.term.name} ${data.term.year}`, w / 2, 31, { align: "center" });
  doc.setDrawColor(...GREEN);
  doc.setLineWidth(0.6);
  doc.line(margin, 35, w - margin, 35);

  doc.setTextColor(30, 36, 48);
  doc.setFontSize(10.5);
  const rec = data.records?.[s.studentId];
  const left = [
    ["Name", s.name],
    ["Admission no", s.admissionNumber],
    ["Class", s.stream],
    ...attendanceRow(rec),
  ];
  const best7 = data.meanRule === "BEST_SEVEN";
  const right: string[][] = [["Term mean", s.meanPercent === null ? "-" : `${s.meanPercent}%`]];
  right.push([cbc ? "Overall level" : "Mean grade", s.meanGrade ?? "-"]);
  if (best7) right.push(["Mean points", s.meanPoints === null || s.meanPoints === undefined ? "-" : s.meanPoints.toFixed(2)]);
  if (!cbc) right.push([best7 ? "Points (best 7)" : "Total points", String(s.totalPoints)]);
  if (ranked) right.push(["Position", s.rank === null ? "-" : `${s.rank} out of ${outOf}`]);
  left.forEach(([k, v], i) => {
    doc.setFont("helvetica", "bold");
    doc.text(`${k}:`, margin, 43 + i * 6);
    doc.setFont("helvetica", "normal");
    doc.text(v, margin + 30, 43 + i * 6);
  });
  right.forEach(([k, v], i) => {
    doc.setFont("helvetica", "bold");
    doc.text(`${k}:`, w / 2 + 8, 43 + i * 6);
    doc.setFont("helvetica", "normal");
    doc.text(v, w / 2 + 42, 43 + i * 6);
  });

  const examHead = data.exams.map((e) => `${e.name} (${e.sharePercent}%)`);
  const head = [[cbc ? "Learning area" : "Subject", ...examHead, "Term %", cbc ? "Level" : "Grade", ...(cbc ? ["Descriptor"] : ["Points"]), ...(ranked ? ["Pos"] : [])]];
  const show = (v: number | null) => (v === null ? "-" : String(v));
  const body = s.subjects.map((c) => [
    best7 && c.counted ? `${c.subject} *` : c.subject,
    ...c.byExam.map(show),
    show(c.percent),
    c.grade ?? "",
    ...(cbc ? [c.descriptor ?? ""] : [c.points === null ? "" : String(c.points)]),
    ...(ranked ? [c.rank === null ? "" : String(c.rank)] : []),
  ]);
  body.push([
    "Mean",
    ...s.examMeans.map((m) => (m === null ? "-" : m.toFixed(1))),
    show(s.meanPercent),
    s.meanGrade ?? "",
    ...(cbc ? [s.meanDescriptor ?? ""] : [String(s.totalPoints)]),
    ...(ranked ? [s.rank === null ? "" : String(s.rank)] : []),
  ]);

  autoTable(doc, {
    startY: 43 + Math.max(left.length, right.length) * 6 + 4,
    head,
    body,
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 2, textColor: [30, 36, 48] },
    headStyles: { fillColor: GREEN, textColor: 255 },
    didParseCell: (hook) => {
      if (hook.section === "body" && hook.row.index === body.length - 1) hook.cell.styles.fontStyle = "bold";
    },
    margin: { left: margin, right: margin },
  });

  let y = lastY(doc) + 8;
  if (best7) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...GREY);
    const note = doc.splitTextToSize(
      s.bestSeven && !s.bestSeven.complete
        ? `* Counts towards the term grade, which is worked out from the best seven subjects. Only ${s.bestSeven.count} subjects could be counted for this learner.`
        : "* Counts towards the term grade, which is worked out from the best seven subjects.",
      w - margin * 2,
    ) as string[];
    doc.text(note, margin, y - 2);
    y += note.length * 3.6;
    doc.setTextColor(30, 36, 48);
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Performance summary", margin, y);
  doc.setFont("helvetica", "normal");
  const lines = doc.splitTextToSize(remark(s.meanPercent), w - margin * 2) as string[];
  doc.text(lines, margin, y + 5.5);
  y += 5.5 + lines.length * 5 + 8;

  doc.setTextColor(...GREY);
  y = drawRemarks(doc, y, margin, w, [
    ["Class teacher's remarks", rec?.classTeacherComment ?? ""],
    ["Principal's remarks", rec?.headTeacherComment ?? ""],
  ]);
  doc.text("Signature:", margin, y);
  doc.line(margin + 20, y, margin + 80, y);
  doc.text("Date:", w / 2 + 8, y);
  doc.line(w / 2 + 20, y, w - margin, y);

  doc.setFontSize(8);
  const note =
    "Term % is the weighted average of the exams the learner sat; an exam missed for any reason is left out, not counted as zero. " +
    `Generated by EduTrack on ${new Date().toLocaleDateString("en-GB")}.`;
  doc.text(doc.splitTextToSize(note, w - margin * 2) as string[], w / 2, doc.internal.pageSize.getHeight() - 13, { align: "center" });
}

/** One page per learner combining the chosen exams of a term. */
export function downloadTermCards(data: TermReportResponse, students: TermStudentResult[], label: string) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  students.forEach((s, i) => {
    if (i > 0) doc.addPage();
    drawTermCard(doc, data, s);
  });
  const base = students.length === 1 ? `${students[0].name} ${data.term.name} ${data.term.year}` : `${label} term report ${data.term.name} ${data.term.year}`;
  downloadBlob(`${safeFilename(base)}.pdf`, pdfBlob(doc, "Report"));
}

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { downloadBlob, safeFilename } from "./download";
import { pdfBlob } from "./pdfSafe";
import { authorName, prettyDate, type Labels } from "./teaching";
import type { Lesson, Scheme } from "./types";

type RGB = [number, number, number];
const NAVY: RGB = [20, 48, 92];
const INK: RGB = [30, 36, 48];
const GREY: RGB = [102, 112, 133];
const LINE: RGB = [194, 208, 230];

const lastY = (doc: jsPDF) => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 0;

function header(doc: jsPDF, school: string, title: string, sub: string, teacher: string): number {
  const w = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...NAVY);
  doc.text(school.toUpperCase(), w / 2, 13, { align: "center" });
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text(title, w / 2, 19.5, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...GREY);
  doc.text(sub, w / 2, 25, { align: "center" });
  doc.text(`Teacher: ${teacher}`, w / 2, 30, { align: "center" });
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.5);
  doc.line(12, 33, w - 12, 33);
  return 37;
}

function pageNumbers(doc: jsPDF) {
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...GREY);
    doc.text(`Page ${i} of ${pages}`, w - 12, h - 7, { align: "right" });
  }
}

/** The scheme of work as a landscape table, one line per lesson. */
export function schemeDoc(s: Scheme, school: string, labels: Labels): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const y = header(doc, school, "SCHEME OF WORK", `${s.classLevel.name}   ${s.subject.name}   ${s.term.name} ${s.term.year}`, authorName(s.author));
  autoTable(doc, {
    startY: y,
    margin: { left: 12, right: 12, bottom: 14 },
    head: [["Wk", "Lsn", labels.strand, labels.subStrand, labels.outcomes, labels.inquiry, labels.experiences, "Resources", "Assessment", "Remarks"]],
    body: s.rows.map((r) => [r.week, r.lesson, r.strand, r.subStrand, r.outcomes, r.inquiry, r.experiences, r.resources, r.assessment, r.remarks]),
    styles: { fontSize: 7.8, cellPadding: 1.6, valign: "top", lineColor: LINE, lineWidth: 0.1, textColor: INK },
    headStyles: { fillColor: NAVY, textColor: 255, fontSize: 8 },
    columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 8 } },
  });
  pageNumbers(doc);
  return doc;
}

export function downloadScheme(s: Scheme, school: string, labels: Labels) {
  downloadBlob(`${safeFilename(`Scheme of work ${s.subject.name} ${s.classLevel.name} ${s.term.name} ${s.term.year}`)}.pdf`, pdfBlob(schemeDoc(s, school, labels), "Scheme of work"));
}

/** One lesson plan as a portrait page: the details, then each section in its own box. */
export function lessonDoc(l: Lesson, school: string, labels: Labels): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const y = header(doc, school, "LESSON PLAN", `${l.classLevel.name}   ${l.subject.name}   ${l.term.name} ${l.term.year}`, authorName(l.author));
  const c = l.content;
  autoTable(doc, {
    startY: y,
    margin: { left: 12, right: 12, bottom: 14 },
    body: [
      ["Topic", l.topic],
      ["Date", prettyDate(l.date) || "Not set"],
      ["Duration", `${l.durationMinutes} minutes`],
    ],
    styles: { fontSize: 9.5, cellPadding: 2, textColor: INK, lineColor: LINE, lineWidth: 0.1 },
    columnStyles: { 0: { cellWidth: 28, fontStyle: "bold", textColor: NAVY } },
    theme: "grid",
  });
  const sections: [string, string][] = [
    [labels.strand, c.strand],
    [labels.subStrand, c.subStrand],
    [labels.outcomes, c.outcomes],
    [labels.inquiry, c.inquiry],
    [labels.competencies, c.competencies],
    [labels.values, c.values],
    ["Learning resources", c.resources],
    ["Introduction", c.introduction],
    [labels.experiences, c.development],
    ["Conclusion", c.conclusion],
    ["Assessment", c.assessment],
    ["Reflection after the lesson", c.reflection],
  ];
  for (const [title, body] of sections) {
    autoTable(doc, {
      startY: lastY(doc) + 3,
      margin: { left: 12, right: 12, bottom: 14 },
      head: [[title]],
      body: [[body.trim() || " "]],
      styles: { fontSize: 9.5, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.1 },
      headStyles: { fillColor: NAVY, textColor: 255, fontSize: 9 },
      theme: "grid",
    });
  }
  pageNumbers(doc);
  return doc;
}

export function downloadLesson(l: Lesson, school: string, labels: Labels) {
  downloadBlob(`${safeFilename(`Lesson plan ${l.topic} ${l.classLevel.name}`)}.pdf`, pdfBlob(lessonDoc(l, school, labels), "Lesson plan"));
}

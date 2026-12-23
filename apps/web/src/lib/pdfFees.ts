import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { downloadBlob, safeFilename } from "./download";
import { amountInWords, kes } from "./money";
import { pdfBlob } from "./pdfSafe";
import type { FeeLearner, FeeReceipt } from "./types";

const NAVY: [number, number, number] = [20, 48, 92];
const GREY: [number, number, number] = [102, 112, 133];
const METHOD: Record<string, string> = { CASH: "Cash", MPESA: "M-Pesa", BANK: "Bank", CHEQUE: "Cheque", OTHER: "Other" };

const dateLabel = (iso: string) => new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Nairobi" });

function lastY(doc: jsPDF): number {
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
}

function header(doc: jsPDF, school: string, county: string | null, title: string) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...NAVY);
  doc.text(school.toUpperCase(), w / 2, 15, { align: "center" });
  if (county) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...GREY);
    doc.text(county, w / 2, 20, { align: "center" });
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(30, 36, 48);
  doc.text(title, w / 2, 27, { align: "center" });
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.6);
  doc.line(14, 30, w - 14, 30);
}

/** One receipt on half an A4 page, so it can be cut or kept whole. */
export function downloadReceipt(r: FeeReceipt) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a5" });
  const w = doc.internal.pageSize.getWidth();
  const margin = 14;
  header(doc, r.school, r.county, "FEE RECEIPT");

  const rows: [string, string][] = [
    ["Receipt no", r.receiptNo],
    ["Date", dateLabel(r.paidAt)],
    ["Received from", r.guardianName ? `${r.guardianName} (guardian of ${r.learner})` : `Guardian of ${r.learner}`],
    ["Learner", `${r.learner}   Adm no ${r.admissionNumber}`],
    ["Class", r.className],
    ["For", `School fees, ${r.term}`],
    ["Amount", `${kes(r.amount)}`],
    ["In words", amountInWords(r.amount)],
    ["Paid by", `${METHOD[r.method] ?? r.method}${r.reference ? `   Ref ${r.reference}` : ""}`],
  ];
  let y = 40;
  doc.setFontSize(10.5);
  for (const [k, v] of rows) {
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...GREY);
    doc.text(k, margin, y);
    doc.setFont("helvetica", k === "Amount" ? "bold" : "normal");
    doc.setTextColor(30, 36, 48);
    doc.setFontSize(k === "Amount" ? 13 : 10.5);
    doc.text(doc.splitTextToSize(v, w - margin * 2 - 36), margin + 36, y);
    doc.setFontSize(10.5);
    y += k === "Amount" ? 8 : 7;
  }
  if (r.balanceAfter !== null) {
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...GREY);
    doc.text("Balance after", margin, y);
    doc.setTextColor(30, 36, 48);
    doc.text(r.balanceAfter < 0 ? `${kes(-r.balanceAfter)} paid in advance` : kes(r.balanceAfter), margin + 36, y);
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...GREY);
  doc.text(`Received by ${r.recordedBy}`, margin, 138);
  doc.text("Signature and stamp: ____________________________", w - margin, 138, { align: "right" });

  if (r.voided) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(64);
    doc.setTextColor(200, 60, 50);
    doc.text("VOID", w / 2, 85, { align: "center", angle: 20 });
  }
  downloadBlob(`${safeFilename(`Receipt ${r.receiptNo}`)}.pdf`, pdfBlob(doc, "Receipt"));
}

/** A learner's fee account across every term, with the payments behind it. */
export function downloadFeeStatement(school: { name: string; county: string | null }, l: FeeLearner) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const margin = 14;
  header(doc, school.name, school.county, "FEE STATEMENT");

  doc.setFontSize(10.5);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(30, 36, 48);
  doc.text(l.student.name, margin, 38);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...GREY);
  doc.text(`Adm no ${l.student.admissionNumber}   ${l.student.className}   ${l.student.residence === "BOARDING" ? "Boarder" : "Day scholar"}`, margin, 44);
  doc.text(`Printed ${dateLabel(new Date().toISOString())}`, doc.internal.pageSize.getWidth() - margin, 38, { align: "right" });

  const rows = l.statement.filter((r) => r.charged !== 0 || r.paid !== 0 || r.adjustments !== 0);
  autoTable(doc, {
    startY: 50,
    head: [["Term", "Fees", "Waivers", "Paid", "Term balance", "Total owed"]],
    body: rows.map((r) => [r.term, kes(r.charged), r.adjustments ? kes(r.adjustments) : "", kes(r.paid), kes(r.balance), kes(r.cumulative)]),
    styles: { fontSize: 9.5, cellPadding: 2.2 },
    headStyles: { fillColor: NAVY },
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right", fontStyle: "bold" } },
    // Headings sit over their figures, so the number columns' headings are right aligned too.
    didParseCell: (d) => {
      if (d.section === "head" && d.column.index >= 1) d.cell.styles.halign = "right";
    },
  });

  const owed = l.statement.length > 0 ? l.statement[l.statement.length - 1].cumulative : 0;
  let y = lastY(doc) + 8;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(30, 36, 48);
  doc.text(owed > 0 ? `Balance due: ${kes(owed)}` : owed < 0 ? `Paid in advance: ${kes(-owed)}` : "Nothing is owed.", margin, y);

  const pays = l.payments;
  if (pays.length > 0) {
    y += 6;
    autoTable(doc, {
      startY: y,
      head: [["Receipt", "Date", "Method", "Reference", "Amount", ""]],
      body: pays.map((p) => [p.receiptNo, dateLabel(p.paidAt), METHOD[p.method] ?? p.method, p.reference ?? "", kes(p.amount), p.voidedAt ? "Voided" : ""]),
      styles: { fontSize: 9, cellPadding: 2 },
      headStyles: { fillColor: NAVY },
      columnStyles: { 4: { halign: "right" } },
      didParseCell: (d) => {
        if (d.section === "head" && d.column.index === 4) d.cell.styles.halign = "right";
      },
    });
  }
  downloadBlob(`${safeFilename(`${l.student.name} fee statement`)}.pdf`, pdfBlob(doc, "Statement"));
}

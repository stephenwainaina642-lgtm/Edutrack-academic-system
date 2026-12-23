import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FeeLearner, FeeReceipt } from "./types";

const saved: { name: string; blob: Blob }[] = [];
vi.mock("./download", () => ({
  downloadBlob: (name: string, blob: Blob) => saved.push({ name, blob }),
  safeFilename: (s: string) => s.replace(/[^A-Za-z0-9 ._-]/g, "").trim(),
}));

const { downloadReceipt, downloadFeeStatement } = await import("./pdfFees");

const receipt: FeeReceipt = {
  receiptNo: "RCP-2026-00042",
  school: "Sample Junior School",
  county: "Nairobi",
  learner: "Amani Test",
  admissionNumber: "2041",
  className: "Grade 7 East",
  guardianName: "Sample Guardian",
  term: "Term 3 2026",
  amount: 12500,
  method: "MPESA",
  reference: "SK12AB34CD",
  paidAt: "2026-10-12T09:00:00.000Z",
  recordedBy: "Grace Wanjiru",
  voided: false,
  balanceAfter: 7500,
};

const learner: FeeLearner = {
  student: { id: "s1", admissionNumber: "2041", name: "Amani Test", className: "Grade 7 East", residence: "BOARDING", guardianName: "Sample Guardian", guardianPhone: "0700000000" },
  statement: [
    { termId: "t1", term: "Term 1 2026", charged: 27000, adjustments: -5000, paid: 22000, balance: 0, cumulative: 0 },
    { termId: "t2", term: "Term 2 2026", charged: 27000, adjustments: 0, paid: 15000, balance: 12000, cumulative: 12000 },
    { termId: "t3", term: "Term 3 2026", charged: 27000, adjustments: 0, paid: 12500, balance: 14500, cumulative: 26500 },
  ],
  payments: [
    { id: "p1", termId: "t3", receiptNo: "RCP-2026-00042", amount: 12500, method: "MPESA", reference: "SK12AB34CD", paidAt: "2026-10-12T09:00:00.000Z", note: null, voidedAt: null, voidReason: null, recordedBy: "Grace Wanjiru" },
    { id: "p2", termId: "t2", receiptNo: "RCP-2026-00011", amount: 15000, method: "CASH", reference: null, paidAt: "2026-06-03T09:00:00.000Z", note: null, voidedAt: "2026-06-04T09:00:00.000Z", voidReason: "Entered twice", recordedBy: "Grace Wanjiru" },
  ],
  adjustments: [],
};

async function text(b: Blob) {
  return Buffer.from(await b.arrayBuffer()).toString("latin1");
}

beforeEach(() => (saved.length = 0));

describe("fee PDFs", () => {
  it("writes a receipt without the library fingerprint", async () => {
    downloadReceipt(receipt);
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe("Receipt RCP-2026-00042.pdf");
    const t = await text(saved[0].blob);
    expect(t.startsWith("%PDF")).toBe(true);
    expect(t).not.toMatch(/jsPDF \d/);
    if (process.env.EDUTRACK_PDF_OUT) writeFileSync(`${process.env.EDUTRACK_PDF_OUT}/receipt.pdf`, Buffer.from(await saved[0].blob.arrayBuffer()));
  });

  it("marks a voided receipt", async () => {
    downloadReceipt({ ...receipt, voided: true });
    expect(saved[0].blob.size).toBeGreaterThan(1000);
  });

  it("writes a statement with arrears and voided payments", async () => {
    downloadFeeStatement({ name: "Sample Junior School", county: "Nairobi" }, learner);
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe("Amani Test fee statement.pdf");
    const t = await text(saved[0].blob);
    expect(t.startsWith("%PDF")).toBe(true);
    expect(t).not.toMatch(/jsPDF \d/);
    if (process.env.EDUTRACK_PDF_OUT) writeFileSync(`${process.env.EDUTRACK_PDF_OUT}/statement.pdf`, Buffer.from(await saved[0].blob.arrayBuffer()));
  });

  it("copes with a learner who has no fees or payments", () => {
    downloadFeeStatement(
      { name: "Sample Junior School", county: null },
      { ...learner, statement: [], payments: [] },
    );
    expect(saved).toHaveLength(1);
  });
});

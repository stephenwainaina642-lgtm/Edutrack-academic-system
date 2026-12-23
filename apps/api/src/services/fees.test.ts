import { describe, expect, it } from "vitest";
import {
  amountProblem,
  chargedFor,
  formatReceiptNo,
  itemApplies,
  normaliseReference,
  receiptSeq,
  referenceRequired,
  statementFor,
  statusOf,
} from "./fees.js";

const g7 = { classLevelId: "g7", residence: "DAY" };
const g7b = { classLevelId: "g7", residence: "BOARDING" };
const g8 = { classLevelId: "g8", residence: null };

const items = [
  { termId: "t1", classLevelId: null, amount: 10000, appliesTo: "ALL" as const },
  { termId: "t1", classLevelId: "g7", amount: 2000, appliesTo: "ALL" as const },
  { termId: "t1", classLevelId: null, amount: 15000, appliesTo: "BOARDERS" as const },
  { termId: "t1", classLevelId: null, amount: 3000, appliesTo: "DAY_SCHOLARS" as const },
  { termId: "t2", classLevelId: null, amount: 9000, appliesTo: "ALL" as const },
];

describe("who is charged", () => {
  it("applies school-wide and class level items", () => {
    expect(itemApplies(items[0], g7)).toBe(true);
    expect(itemApplies(items[1], g7)).toBe(true);
    expect(itemApplies(items[1], g8)).toBe(false);
  });

  it("charges boarding fees only to boarders and day fees only to day scholars", () => {
    expect(itemApplies(items[2], g7b)).toBe(true);
    expect(itemApplies(items[2], g7)).toBe(false);
    expect(itemApplies(items[3], g7)).toBe(true);
    expect(itemApplies(items[3], g7b)).toBe(false);
  });

  it("treats a learner with no residence recorded as a day scholar", () => {
    expect(itemApplies(items[3], g8)).toBe(true);
    expect(itemApplies(items[2], g8)).toBe(false);
  });

  it("adds up a term's charges", () => {
    expect(chargedFor(items, g7, "t1")).toBe(15000); // 10000 + 2000 + 3000
    expect(chargedFor(items, g7b, "t1")).toBe(27000); // 10000 + 2000 + 15000
    expect(chargedFor(items, g8, "t1")).toBe(13000);
    expect(chargedFor(items, g7, "t2")).toBe(9000);
    expect(chargedFor(items, g7, "none")).toBe(0);
  });
});

describe("statements", () => {
  const terms = [
    { id: "t2", startDate: new Date("2026-05-01") },
    { id: "t1", startDate: new Date("2026-01-05") },
  ];

  it("lists terms oldest first and carries arrears forward", () => {
    const s = statementFor({
      terms,
      items,
      learner: g7,
      payments: [{ termId: "t1", amount: 10000, voidedAt: null }],
      adjustments: [],
    });
    expect(s.map((r) => r.termId)).toEqual(["t1", "t2"]);
    expect(s[0]).toMatchObject({ charged: 15000, paid: 10000, balance: 5000, cumulative: 5000 });
    expect(s[1]).toMatchObject({ charged: 9000, paid: 0, balance: 9000, cumulative: 14000 });
  });

  it("ignores voided payments", () => {
    const s = statementFor({
      terms,
      items,
      learner: g7,
      payments: [
        { termId: "t1", amount: 15000, voidedAt: new Date() },
        { termId: "t1", amount: 5000, voidedAt: null },
      ],
      adjustments: [],
    });
    expect(s[0].paid).toBe(5000);
    expect(s[0].balance).toBe(10000);
  });

  it("applies waivers as negative adjustments", () => {
    const s = statementFor({
      terms,
      items,
      learner: g7,
      payments: [],
      adjustments: [{ termId: "t1", amount: -5000 }],
    });
    expect(s[0]).toMatchObject({ adjustments: -5000, balance: 10000 });
  });

  it("shows a negative cumulative balance when a guardian has paid ahead", () => {
    const s = statementFor({
      terms,
      items,
      learner: g7,
      payments: [{ termId: "t1", amount: 20000, voidedAt: null }],
      adjustments: [],
    });
    expect(s[0].balance).toBe(-5000);
    expect(s[1].cumulative).toBe(4000);
  });
});

describe("status", () => {
  it("names the state of an account", () => {
    expect(statusOf(15000, 0)).toBe("PAID");
    expect(statusOf(15000, 15000)).toBe("UNPAID");
    expect(statusOf(15000, 5000)).toBe("PART");
    expect(statusOf(15000, -100)).toBe("OVERPAID");
    expect(statusOf(0, 0)).toBe("NO_FEES");
  });
});

describe("receipts and amounts", () => {
  it("formats and reads receipt numbers", () => {
    expect(formatReceiptNo(2026, 7)).toBe("RCP-2026-00007");
    expect(formatReceiptNo(2026, 123456)).toBe("RCP-2026-123456");
    expect(receiptSeq("RCP-2026-00007", 2026)).toBe(7);
    expect(receiptSeq("RCP-2025-00007", 2026)).toBe(0);
    expect(receiptSeq(null, 2026)).toBe(0);
    expect(receiptSeq("junk", 2026)).toBe(0);
  });

  it("validates amounts", () => {
    expect(amountProblem(5000)).toBeNull();
    expect(amountProblem(0)).toMatch(/zero/);
    expect(amountProblem(-5)).toMatch(/more than zero/);
    expect(amountProblem(-5, { allowNegative: true })).toBeNull();
    expect(amountProblem(12.5)).toMatch(/whole/);
    expect(amountProblem(99_999_999)).toMatch(/too large/);
  });

  it("requires a reference for electronic and bank payments only", () => {
    expect(referenceRequired("MPESA")).toBe(true);
    expect(referenceRequired("BANK")).toBe(true);
    expect(referenceRequired("CHEQUE")).toBe(true);
    expect(referenceRequired("CASH")).toBe(false);
    expect(referenceRequired("OTHER")).toBe(false);
  });

  it("normalises references so the same M-Pesa code is recognised", () => {
    expect(normaliseReference(" sk12 ab34 ")).toBe("SK12AB34");
  });
});

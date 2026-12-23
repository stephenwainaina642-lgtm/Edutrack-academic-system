/**
 * Fee calculations that need no database. All amounts are whole Kenya shillings (integers), so
 * there is no rounding anywhere.
 */

export type Applies = "ALL" | "BOARDERS" | "DAY_SCHOLARS";
export type PaymentMethod = "CASH" | "MPESA" | "BANK" | "CHEQUE" | "OTHER";

export interface FeeItemLite {
  termId: string;
  classLevelId: string | null;
  amount: number;
  appliesTo: Applies;
}

export interface LearnerLite {
  classLevelId: string;
  residence: string | null;
}

export interface TermLite {
  id: string;
  startDate: Date;
}

export interface PaymentLite {
  termId: string;
  amount: number;
  voidedAt: Date | null;
}

export interface AdjustmentLite {
  termId: string;
  amount: number;
}

/** Whether a fee item is charged to this learner. A learner with no residence recorded counts as a day scholar. */
export function itemApplies(item: FeeItemLite, learner: LearnerLite): boolean {
  if (item.classLevelId && item.classLevelId !== learner.classLevelId) return false;
  const boarder = learner.residence === "BOARDING";
  if (item.appliesTo === "BOARDERS") return boarder;
  if (item.appliesTo === "DAY_SCHOLARS") return !boarder;
  return true;
}

export function chargedFor(items: FeeItemLite[], learner: LearnerLite, termId: string): number {
  return items.filter((i) => i.termId === termId && itemApplies(i, learner)).reduce((n, i) => n + i.amount, 0);
}

export type FeeStatus = "PAID" | "PART" | "UNPAID" | "OVERPAID" | "NO_FEES";

export function statusOf(charged: number, balance: number): FeeStatus {
  if (balance < 0) return "OVERPAID";
  if (charged <= 0 && balance === 0) return "NO_FEES";
  if (balance === 0) return "PAID";
  if (balance >= charged) return "UNPAID";
  return "PART";
}

export interface TermStatement {
  termId: string;
  charged: number;
  adjustments: number;
  paid: number;
  /** What the learner owes for this term alone. */
  balance: number;
  /** What the learner owes up to and including this term (arrears carried forward). */
  cumulative: number;
}

/**
 * One row per term, oldest first. Voided payments never count. A negative cumulative balance means
 * the guardian has paid ahead.
 */
export function statementFor(args: {
  terms: TermLite[];
  items: FeeItemLite[];
  learner: LearnerLite;
  payments: PaymentLite[];
  adjustments: AdjustmentLite[];
}): TermStatement[] {
  const terms = [...args.terms].sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
  let running = 0;
  return terms.map((t) => {
    const charged = chargedFor(args.items, args.learner, t.id);
    const adjustments = args.adjustments.filter((a) => a.termId === t.id).reduce((n, a) => n + a.amount, 0);
    const paid = args.payments.filter((p) => p.termId === t.id && !p.voidedAt).reduce((n, p) => n + p.amount, 0);
    const balance = charged + adjustments - paid;
    running += balance;
    return { termId: t.id, charged, adjustments, paid, balance, cumulative: running };
  });
}

export function formatReceiptNo(year: number, seq: number): string {
  return `RCP-${year}-${String(seq).padStart(5, "0")}`;
}

/** The sequence number inside a receipt number for the given year, or 0 when it does not match. */
export function receiptSeq(receiptNo: string | null | undefined, year: number): number {
  const m = /^RCP-(\d{4})-(\d{5,})$/.exec(receiptNo ?? "");
  return m && Number(m[1]) === year ? Number(m[2]) : 0;
}

export const MAX_AMOUNT = 10_000_000;

export function amountProblem(n: number, opts: { allowNegative?: boolean } = {}): string | null {
  if (!Number.isInteger(n)) return "Enter a whole number of shillings.";
  if (n === 0) return "The amount cannot be zero.";
  if (n < 0 && !opts.allowNegative) return "The amount must be more than zero.";
  if (Math.abs(n) > MAX_AMOUNT) return "That amount is too large.";
  return null;
}

/** M-Pesa, bank and cheque payments need a reference so the money can be traced. */
export function referenceRequired(method: PaymentMethod): boolean {
  return method === "MPESA" || method === "BANK" || method === "CHEQUE";
}

/** Normalises an M-Pesa code or bank reference for duplicate checks. */
export function normaliseReference(ref: string): string {
  return ref.trim().toUpperCase().replace(/\s+/g, "");
}

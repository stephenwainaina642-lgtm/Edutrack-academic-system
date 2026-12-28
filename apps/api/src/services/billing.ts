/**
 * Independent-teacher subscriptions: trial and paid periods, and the M-Pesa (Daraja) request and
 * callback shapes. Everything here is free of the database and the network so it can be tested.
 */

export type SubscriptionState = "TRIAL" | "ACTIVE" | "EXPIRED";

export interface SubscriptionDates {
  trialEndsAt: Date;
  paidUntil: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Paid time wins over the trial; after both have run out the workspace is read-only. */
export function subscriptionState(sub: SubscriptionDates, now = new Date()): { state: SubscriptionState; endsAt: Date; daysLeft: number } {
  const paid = sub.paidUntil && sub.paidUntil.getTime() > now.getTime() ? sub.paidUntil : null;
  const trial = sub.trialEndsAt.getTime() > now.getTime() ? sub.trialEndsAt : null;
  const endsAt = paid ?? trial ?? (sub.paidUntil && sub.paidUntil > sub.trialEndsAt ? sub.paidUntil : sub.trialEndsAt);
  const state: SubscriptionState = paid ? "ACTIVE" : trial ? "TRIAL" : "EXPIRED";
  const daysLeft = state === "EXPIRED" ? 0 : Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / DAY_MS));
  return { state, endsAt, daysLeft };
}

/** A paid term starts when current access ends, so time left on a trial or an earlier payment is never lost. */
export function extendPaidUntil(sub: SubscriptionDates, days: number, now = new Date()): Date {
  const start = Math.max(now.getTime(), sub.paidUntil?.getTime() ?? 0, sub.trialEndsAt.getTime());
  return new Date(start + days * DAY_MS);
}

/** An expired workspace can still be read and exported, but nothing can be added or changed. */
export function blocksRequest(method: string, state: SubscriptionState): boolean {
  if (state !== "EXPIRED") return false;
  return !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}

export interface BillingSettings {
  trialDays: number;
  termDays: number;
  priceKes: number;
}

export function readBillingSettings(env: Record<string, string | undefined>): BillingSettings {
  const num = (v: string | undefined, fallback: number, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? Math.floor(n) : fallback;
  };
  return {
    trialDays: num(env.TEACHER_TRIAL_DAYS, 14, 1, 90),
    termDays: num(env.TEACHER_TERM_DAYS, 90, 30, 200),
    // No default price: it is a business decision. Zero means payments are not switched on.
    priceKes: num(env.TEACHER_TERM_PRICE_KES, 0, 0, 100_000),
  };
}

// ---- M-Pesa (Daraja) ------------------------------------------------------------------------------

/** Daraja wants YYYYMMDDHHmmss; Nairobi time (UTC+3, no daylight saving). */
export function stkTimestamp(now = new Date()): string {
  const d = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

export function stkPassword(shortcode: string, passkey: string, timestamp: string): string {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`).toString("base64");
}

/** Daraja takes the number as 2547XXXXXXXX, without a plus sign. */
export function darajaPhone(normalised: string): string {
  return normalised.replace(/^\+/, "");
}

export interface StkOutcome {
  merchantRequestId: string;
  checkoutRequestId: string;
  resultCode: number;
  resultDesc: string;
  amount: number | null;
  receipt: string | null;
  phone: string | null;
}

/** Reads the body Safaricom posts to the callback, or the answer to a status query. Null when it is not that shape. */
export function parseStkCallback(body: unknown): StkOutcome | null {
  const root = (body as { Body?: { stkCallback?: unknown } } | null)?.Body?.stkCallback as Record<string, unknown> | undefined;
  if (!root || typeof root !== "object") return null;
  const checkoutRequestId = root.CheckoutRequestID;
  const merchantRequestId = root.MerchantRequestID;
  const resultCode = Number(root.ResultCode);
  if (typeof checkoutRequestId !== "string" || !checkoutRequestId || typeof merchantRequestId !== "string" || !Number.isFinite(resultCode)) return null;
  const items = (root.CallbackMetadata as { Item?: { Name?: string; Value?: unknown }[] } | undefined)?.Item ?? [];
  const pick = (name: string) => items.find((i) => i?.Name === name)?.Value;
  const amount = Number(pick("Amount"));
  const receipt = pick("MpesaReceiptNumber");
  const phone = pick("PhoneNumber");
  return {
    merchantRequestId,
    checkoutRequestId,
    resultCode,
    resultDesc: typeof root.ResultDesc === "string" ? root.ResultDesc.slice(0, 200) : "",
    amount: Number.isFinite(amount) ? amount : null,
    receipt: typeof receipt === "string" && /^[A-Z0-9]{8,14}$/.test(receipt) ? receipt : null,
    phone: phone === undefined || phone === null ? null : String(phone),
  };
}

/**
 * Whether a callback may grant access: Safaricom says it succeeded, the receipt is present, and the
 * amount paid is exactly what we asked for. Anything else leaves the subscription untouched.
 */
export function callbackGrantsAccess(outcome: StkOutcome, expectedAmount: number): { ok: true } | { ok: false; reason: string } {
  if (outcome.resultCode !== 0) return { ok: false, reason: outcome.resultDesc || `Payment not completed (${outcome.resultCode})` };
  if (!outcome.receipt) return { ok: false, reason: "No M-Pesa receipt in the confirmation" };
  if (outcome.amount !== expectedAmount) return { ok: false, reason: "Amount paid did not match the amount requested" };
  return { ok: true };
}

/** Result codes that mean the customer is still deciding; anything else from a status query is final. */
export function stkStillPending(resultCode: number): boolean {
  return resultCode === 4999;
}

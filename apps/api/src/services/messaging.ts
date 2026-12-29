import { createHash, timingSafeEqual } from "node:crypto";
import { createTransport } from "nodemailer";
import { config } from "../config.js";

export type SendOutcome = { status: "SENT" | "FAILED" | "DRY_RUN"; providerRef?: string; error?: string };

// ---- Pure helpers (unit tested) -----------------------------------------------------------------

/** Normalises a Kenyan mobile number to +254XXXXXXXXX, or null if it is not a valid mobile. */
export function normalizeKenyanPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.startsWith("254")) d = d.slice(3);
  else if (d.startsWith("0")) d = d.slice(1);
  // Safaricom, Airtel and Telkom mobiles start 7 or 1 and have 9 digits after the country code.
  if (!/^[17]\d{8}$/.test(d)) return null;
  return `+254${d}`;
}

export function isEmail(v: string | null | undefined): v is string {
  return !!v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}

export interface ResultMessageInput {
  school: string;
  learner: string;
  exam: string;
  term: string;
  year: string;
  cbc: boolean;
  ranked: boolean;
  meanPercent: number;
  meanGrade: string | null;
  rank: number | null;
  rankedCount: number;
  totalPoints: number;
  subjects: { subject: string; status: string; percent: number | null; grade: string | null }[];
}

const SMS_LIMIT = 300; // two GSM-7 segments

function shortName(s: string): string {
  return s.length <= 5 ? s : s.slice(0, 4) + ".";
}

/** Compact SMS: headline first, then as many subjects as fit. */
export function buildResultsSms(m: ResultMessageInput): string {
  const head =
    `${m.school}: ${m.learner}, ${m.exam} ${m.term} ${m.year}. ` +
    `${m.cbc ? "Overall" : "Mean"} ${m.meanPercent}%${m.meanGrade ? ` (${m.meanGrade})` : ""}` +
    (m.ranked && m.rank !== null ? `, Pos ${m.rank}/${m.rankedCount}` : "") +
    (!m.cbc ? `, Pts ${m.totalPoints}` : "") +
    ".";
  let out = head;
  const parts: string[] = [];
  for (const s of m.subjects) {
    if (s.status !== "PRESENT" || s.percent === null) continue;
    const piece = `${shortName(s.subject)} ${s.percent}${s.grade ? s.grade : ""}`;
    if ((out + " " + [...parts, piece].join(", ")).length > SMS_LIMIT) break;
    parts.push(piece);
  }
  if (parts.length) out += " " + parts.join(", ");
  return out.length > SMS_LIMIT ? out.slice(0, SMS_LIMIT - 1) + "…" : out;
}

export function buildResultsEmail(m: ResultMessageInput): { subject: string; body: string } {
  const lines = m.subjects.map((s) => {
    if (s.status === "ABSENT") return `  ${s.subject}: absent`;
    if (s.status === "EXEMPT") return `  ${s.subject}: not taken`;
    if (s.percent === null) return `  ${s.subject}: not available`;
    return `  ${s.subject}: ${s.percent}%${s.grade ? ` (${s.grade})` : ""}`;
  });
  const summary = [
    `${m.cbc ? "Overall score" : "Mean score"}: ${m.meanPercent}%${m.meanGrade ? ` (${m.meanGrade})` : ""}`,
    ...(m.ranked && m.rank !== null ? [`Position: ${m.rank} out of ${m.rankedCount}`] : []),
    ...(!m.cbc ? [`Total points: ${m.totalPoints}`] : []),
  ];
  return {
    subject: `${m.exam} results: ${m.learner}`,
    body: [
      `Dear Parent/Guardian,`,
      ``,
      `Here are ${m.learner}'s results for ${m.exam} (${m.term} ${m.year}) at ${m.school}.`,
      ``,
      ...lines,
      ``,
      ...summary,
      ``,
      `Please contact the school if you have any questions about these results.`,
      ``,
      m.school,
    ].join("\n"),
  };
}

/** Reads an Africa's Talking messaging response. Status codes 100-102 mean processed, sent or queued. */
export function parseAfricasTalking(json: unknown): SendOutcome {
  const data = (json as { SMSMessageData?: { Message?: string; Recipients?: Record<string, unknown>[] } })?.SMSMessageData;
  const r = data?.Recipients?.[0];
  if (!r) return { status: "FAILED", error: data?.Message ?? "No recipient in the provider response" };
  const code = Number(r.statusCode);
  if (code >= 100 && code <= 102) return { status: "SENT", providerRef: typeof r.messageId === "string" ? r.messageId : undefined };
  return { status: "FAILED", error: typeof r.status === "string" ? r.status : `Provider status ${code}` };
}

export type DeliveryState = "PENDING" | "DELIVERED" | "FAILED";
export interface DeliveryReport {
  providerRef: string;
  state: DeliveryState;
  error: string | null;
}

/**
 * Reads the report Africa's Talking posts when the phone network answers. "Success" is the only
 * delivered state; "Sent", "Submitted" and "Buffered" mean it is still on its way; anything else
 * (Failed, Rejected, ...) is a failure. Returns null for a body that is not a delivery report.
 */
export function parseDeliveryReport(body: unknown): DeliveryReport | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const id = typeof b.id === "string" ? b.id.trim() : "";
  const status = typeof b.status === "string" ? b.status.trim().toLowerCase() : "";
  if (!id || !status || id.length > 100) return null;
  if (status === "success") return { providerRef: id, state: "DELIVERED", error: null };
  if (status === "sent" || status === "submitted" || status === "buffered") return { providerRef: id, state: "PENDING", error: null };
  const reason = typeof b.failureReason === "string" && b.failureReason.trim() ? b.failureReason.trim().slice(0, 200) : null;
  return { providerRef: id, state: "FAILED", error: reason ?? `Network reported ${status}` };
}

/** Most SMS one school may send in a day, across results and fee reminders. Set SMS_DAILY_CAP to change it. */
export function dailySmsCap(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.SMS_DAILY_CAP);
  return Number.isFinite(n) && n >= 0 && n <= 100_000 && env.SMS_DAILY_CAP !== undefined && env.SMS_DAILY_CAP !== "" ? Math.floor(n) : 2000;
}

/** How many of `wanted` messages still fit under the day's cap. */
export function smsAllowance(usedToday: number, cap: number, wanted: number): { allowed: number; blocked: boolean } {
  const room = Math.max(0, cap - usedToday);
  return { allowed: Math.min(room, wanted), blocked: wanted > room };
}

/** Midnight at the start of today in Nairobi (UTC+3, no daylight saving). */
export function startOfNairobiDay(now = new Date()): Date {
  const shifted = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  shifted.setUTCHours(0, 0, 0, 0);
  return new Date(shifted.getTime() - 3 * 60 * 60 * 1000);
}

/** Constant-time comparison for the callback secret. */
export function secretMatches(given: unknown, expected: string): boolean {
  if (!expected || typeof given !== "string") return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

// ---- Delivery -----------------------------------------------------------------------------------------

export function smsConfigured(): boolean {
  return !!(config.messaging.atUsername && config.messaging.atApiKey);
}

export function emailConfigured(): boolean {
  return !!(config.messaging.smtpHost && config.messaging.mailFrom);
}

export async function sendSms(to: string, body: string): Promise<SendOutcome> {
  if (!smsConfigured()) return { status: "DRY_RUN" };
  const m = config.messaging;
  const url = m.atSandbox
    ? "https://api.sandbox.africastalking.com/version1/messaging"
    : "https://api.africastalking.com/version1/messaging";
  const form = new URLSearchParams({ username: m.atUsername, to, message: body });
  if (m.atSenderId) form.set("from", m.atSenderId);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { apiKey: m.atApiKey, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { status: "FAILED", error: `Provider returned HTTP ${res.status}` };
    return parseAfricasTalking(await res.json());
  } catch (e) {
    return { status: "FAILED", error: e instanceof Error ? e.message : "Could not reach the SMS provider" };
  }
}

let transport: ReturnType<typeof createTransport> | null = null;

export async function sendEmail(to: string, subject: string, body: string): Promise<SendOutcome> {
  if (!emailConfigured()) return { status: "DRY_RUN" };
  const m = config.messaging;
  try {
    transport ??= createTransport({
      host: m.smtpHost,
      port: m.smtpPort,
      secure: m.smtpPort === 465,
      auth: m.smtpUser ? { user: m.smtpUser, pass: m.smtpPass } : undefined,
    });
    const info = await transport.sendMail({ from: m.mailFrom, to, subject, text: body });
    return { status: "SENT", providerRef: info.messageId };
  } catch (e) {
    return { status: "FAILED", error: e instanceof Error ? e.message : "Could not send the email" };
  }
}

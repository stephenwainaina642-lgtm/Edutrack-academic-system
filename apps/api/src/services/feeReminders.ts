import { normalizeKenyanPhone } from "./messaging.js";

/**
 * Fee reminders to guardians. Everything here is database-free so the rules can be tested:
 * who is reminded, who is skipped and why, and what the message says.
 */

export const REMINDER_MAX_NOTE = 120;
export const REMINDER_MAX_PER_SEND = 500;

export interface ReminderRow {
  studentId: string;
  name: string;
  admissionNumber: string;
  className: string;
  balance: number;
  guardianPhone: string | null;
}

export interface ReminderItem {
  studentId: string;
  name: string;
  className: string;
  balance: number;
  to: string;
  body: string;
}

export interface ReminderSkip {
  studentId: string;
  name: string;
  reason: string;
}

/** Keeps the school's payment instructions to one plain line: no line breaks, no runs of spaces. */
export function cleanNote(note: string | null | undefined): string {
  return (note ?? "").replace(/\s+/g, " ").trim().slice(0, REMINDER_MAX_NOTE);
}

const money = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;

export function buildFeeReminderSms(input: { school: string; firstName: string; balance: number; term: string; note?: string | null }): string {
  const note = cleanNote(input.note);
  const parts = [
    `${input.school}: ${input.firstName}'s fee balance is ${money(input.balance)} (${input.term}).`,
    note && (/[.!?]$/.test(note) ? note : `${note}.`),
    "Please ignore this if you have already paid. Thank you.",
  ];
  return parts.filter(Boolean).join(" ");
}

// Characters a basic (GSM 7-bit) SMS can carry. Anything else, such as curly quotes, makes the phone use a shorter 70-character limit.
const GSM_BASIC = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;

/** How many text messages the guardian is billed for, and how many characters it has. */
export function smsLength(text: string): { characters: number; segments: number; unicode: boolean } {
  const unicode = !GSM_BASIC.test(text);
  const characters = text.length;
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  const segments = characters === 0 ? 0 : characters <= single ? 1 : Math.ceil(characters / multi);
  return { characters, segments, unicode };
}

export interface PlanInput {
  rows: ReminderRow[];
  school: string;
  term: string;
  note?: string | null;
  /** Only learners owing at least this much (whole shillings, at least 1). */
  minBalance: number;
  /** Do not remind someone again within this many days. 0 turns the check off. */
  remindAfterDays: number;
  /** When each learner was last reminded. */
  lastReminded: ReadonlyMap<string, Date>;
  /** Guardian numbers (+254 form) that asked not to get SMS. */
  optedOut: ReadonlySet<string>;
  /** Limit to these learners, for example the ones ticked on screen. */
  onlyIds?: ReadonlySet<string> | null;
  now?: Date;
}

const DAY = 24 * 60 * 60 * 1000;

export function planFeeReminders(input: PlanInput): { items: ReminderItem[]; skipped: ReminderSkip[] } {
  const now = input.now ?? new Date();
  const min = Math.max(1, Math.floor(input.minBalance));
  const items: ReminderItem[] = [];
  const skipped: ReminderSkip[] = [];

  const owing = input.rows
    .filter((r) => r.balance >= min && (!input.onlyIds || input.onlyIds.has(r.studentId)))
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));

  for (const r of owing) {
    const skip = (reason: string) => skipped.push({ studentId: r.studentId, name: r.name, reason });
    const to = normalizeKenyanPhone(r.guardianPhone);
    if (!to) {
      skip(r.guardianPhone ? "The guardian phone number is not a valid Kenyan mobile" : "No guardian phone number");
      continue;
    }
    if (input.optedOut.has(to)) {
      skip("Guardian asked not to receive SMS");
      continue;
    }
    const last = input.lastReminded.get(r.studentId);
    if (last && input.remindAfterDays > 0) {
      const days = Math.floor((now.getTime() - last.getTime()) / DAY);
      if (days < input.remindAfterDays) {
        skip(days <= 0 ? "Reminded today" : `Reminded ${days === 1 ? "yesterday" : `${days} days ago`}`);
        continue;
      }
    }
    items.push({
      studentId: r.studentId,
      name: r.name,
      className: r.className,
      balance: r.balance,
      to,
      body: buildFeeReminderSms({ school: input.school, firstName: r.name.split(" ")[0] || r.name, balance: r.balance, term: input.term, note: input.note }),
    });
  }
  return { items, skipped };
}

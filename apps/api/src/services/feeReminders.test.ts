import { describe, expect, it } from "vitest";
import { buildFeeReminderSms, cleanNote, planFeeReminders, smsLength, type ReminderRow } from "./feeReminders.js";

const NOW = new Date("2026-12-23T09:00:00Z");
const row = (id: string, name: string, balance: number, phone: string | null = "0712345678"): ReminderRow => ({
  studentId: id,
  name,
  admissionNumber: id,
  className: "Grade 7 East",
  balance,
  guardianPhone: phone,
});
const base = { school: "Sample Junior School", term: "Term 3 2026", minBalance: 1, remindAfterDays: 7, lastReminded: new Map(), optedOut: new Set<string>(), now: NOW };

describe("cleanNote", () => {
  it("makes the note one plain line and cuts it to length", () => {
    expect(cleanNote("  Pay via\n Paybill   123456  ")).toBe("Pay via Paybill 123456");
    expect(cleanNote("x".repeat(300))).toHaveLength(120);
    expect(cleanNote(null)).toBe("");
  });
});

describe("buildFeeReminderSms", () => {
  it("names the learner, the balance and the term", () => {
    const s = buildFeeReminderSms({ school: "Sample Junior School", firstName: "Amani", balance: 12500, term: "Term 3 2026" });
    expect(s).toContain("Amani");
    expect(s).toContain("KES 12,500");
    expect(s).toContain("Term 3 2026");
    expect(s).toContain("ignore this if you have already paid");
  });

  it("adds the school's payment instructions as a sentence", () => {
    const s = buildFeeReminderSms({ school: "S", firstName: "A", balance: 100, term: "T", note: "Paybill 123456 account is the admission number" });
    expect(s).toContain("Paybill 123456 account is the admission number.");
    expect(buildFeeReminderSms({ school: "S", firstName: "A", balance: 100, term: "T", note: "Pay at the bursar's office!" })).toContain("office!");
  });

  it("does not leave a gap when there is no note", () => {
    expect(buildFeeReminderSms({ school: "S", firstName: "A", balance: 100, term: "T", note: "  " })).not.toMatch(/\s{2}/);
  });
});

describe("smsLength", () => {
  it("counts one message up to 160 plain characters", () => {
    expect(smsLength("a".repeat(160))).toEqual({ characters: 160, segments: 1, unicode: false });
    expect(smsLength("a".repeat(161)).segments).toBe(2);
    expect(smsLength("a".repeat(306)).segments).toBe(2);
    expect(smsLength("a".repeat(307)).segments).toBe(3);
  });
  it("uses the shorter limit once a special character appears", () => {
    expect(smsLength("Fee \u2019balance").unicode).toBe(true);
    expect(smsLength("a".repeat(70) + "\u2019").segments).toBe(2);
  });
  it("handles an empty text", () => {
    expect(smsLength("").segments).toBe(0);
  });
});

describe("planFeeReminders", () => {
  it("reminds only learners who owe at least the minimum, largest balance first", () => {
    const { items } = planFeeReminders({ ...base, rows: [row("a", "Amani Test", 500), row("b", "Baraka Example", 9000), row("c", "Cheche Sample", 0), row("d", "Dala Demo", -200)], minBalance: 100 });
    expect(items.map((i) => i.name)).toEqual(["Baraka Example", "Amani Test"]);
    expect(items[0].to).toBe("+254712345678");
  });

  it("never reminds someone who owes nothing, even with a minimum of zero", () => {
    const { items } = planFeeReminders({ ...base, rows: [row("a", "Amani Test", 0)], minBalance: 0 });
    expect(items).toHaveLength(0);
  });

  it("skips and explains missing, invalid and opted-out numbers", () => {
    const { items, skipped } = planFeeReminders({
      ...base,
      rows: [row("a", "Amani Test", 100, null), row("b", "Baraka Example", 100, "12345"), row("c", "Cheche Sample", 100, "0700000003"), row("d", "Dala Demo", 100)],
      optedOut: new Set(["+254700000003"]),
    });
    expect(items.map((i) => i.name)).toEqual(["Dala Demo"]);
    expect(Object.fromEntries(skipped.map((s) => [s.name, s.reason]))).toEqual({
      "Amani Test": "No guardian phone number",
      "Baraka Example": "The guardian phone number is not a valid Kenyan mobile",
      "Cheche Sample": "Guardian asked not to receive SMS",
    });
  });

  it("does not remind again too soon", () => {
    const lastReminded = new Map([
      ["a", new Date("2026-12-22T09:00:00Z")],
      ["b", new Date("2026-12-15T08:00:00Z")],
      ["c", new Date("2026-12-23T07:00:00Z")],
    ]);
    const { items, skipped } = planFeeReminders({ ...base, rows: [row("a", "Amani Test", 100), row("b", "Baraka Example", 100), row("c", "Cheche Sample", 100)], lastReminded });
    expect(items.map((i) => i.name)).toEqual(["Baraka Example"]);
    expect(skipped.map((s) => s.reason).sort()).toEqual(["Reminded today", "Reminded yesterday"]);
  });

  it("can switch the repeat check off", () => {
    const lastReminded = new Map([["a", new Date("2026-12-23T07:00:00Z")]]);
    expect(planFeeReminders({ ...base, rows: [row("a", "Amani Test", 100)], lastReminded, remindAfterDays: 0 }).items).toHaveLength(1);
  });

  it("limits to the learners asked for", () => {
    const { items } = planFeeReminders({ ...base, rows: [row("a", "Amani Test", 100), row("b", "Baraka Example", 100)], onlyIds: new Set(["b"]) });
    expect(items.map((i) => i.studentId)).toEqual(["b"]);
  });

  it("writes each message for its own learner", () => {
    const { items } = planFeeReminders({ ...base, rows: [row("a", "Amani Test", 1500), row("b", "Baraka Example", 2500)] });
    expect(items.find((i) => i.studentId === "a")!.body).toMatch(/Amani.*KES 1,500/);
    expect(items.find((i) => i.studentId === "b")!.body).toMatch(/Baraka.*KES 2,500/);
    expect(items.find((i) => i.studentId === "a")!.body).not.toContain("Baraka");
  });
});

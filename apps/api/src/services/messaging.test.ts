import { describe, expect, it } from "vitest";
import { buildResultsEmail, buildResultsSms, isEmail, normalizeKenyanPhone, parseAfricasTalking, type ResultMessageInput } from "./messaging.js";

describe("normalizeKenyanPhone", () => {
  it.each([
    ["0712345678", "+254712345678"],
    ["0112345678", "+254112345678"],
    ["712345678", "+254712345678"],
    ["254712345678", "+254712345678"],
    ["+254 712 345 678", "+254712345678"],
    ["0712-345-678", "+254712345678"],
  ])("accepts %s", (input, expected) => expect(normalizeKenyanPhone(input)).toBe(expected));

  it.each(["", "0212345678", "071234567", "07123456789", "abc", "+255712345678"])("rejects %s", (input) =>
    expect(normalizeKenyanPhone(input)).toBeNull(),
  );
  it("handles null and undefined", () => {
    expect(normalizeKenyanPhone(null)).toBeNull();
    expect(normalizeKenyanPhone(undefined)).toBeNull();
  });
});

describe("isEmail", () => {
  it("checks the basic shape", () => {
    expect(isEmail("parent@example.com")).toBe(true);
    expect(isEmail("parent@example")).toBe(false);
    expect(isEmail("")).toBe(false);
  });
});

const base: ResultMessageInput = {
  school: "Demo Secondary",
  learner: "Amina Hassan",
  exam: "End of Term 3",
  term: "Term 3",
  year: "2026",
  cbc: false,
  ranked: true,
  meanPercent: 70,
  meanGrade: "B+",
  rank: 3,
  rankedCount: 40,
  totalPoints: 71,
  subjects: [
    { subject: "Mathematics", status: "PRESENT", percent: 61, grade: "B-" },
    { subject: "English", status: "PRESENT", percent: 79, grade: "A-" },
    { subject: "Biology", status: "EXEMPT", percent: null, grade: null },
  ],
};

describe("results SMS", () => {
  it("puts the headline first and skips exempt subjects", () => {
    const sms = buildResultsSms(base);
    expect(sms).toContain("Amina Hassan");
    expect(sms).toContain("Mean 70% (B+), Pos 3/40, Pts 71.");
    expect(sms).toContain("Math. 61B-");
    expect(sms).not.toContain("Biol");
  });
  it("omits position and points for CBC", () => {
    const sms = buildResultsSms({ ...base, cbc: true, ranked: false, meanGrade: "ME" });
    expect(sms).toContain("Overall 70% (ME)");
    expect(sms).not.toContain("Pos");
    expect(sms).not.toContain("Pts");
  });
  it("never exceeds two segments", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ subject: `Subject${i}`, status: "PRESENT", percent: 50, grade: "C" }));
    expect(buildResultsSms({ ...base, subjects: many }).length).toBeLessThanOrEqual(300);
  });
});

describe("results email", () => {
  it("lists every subject, including absent and not taken", () => {
    const e = buildResultsEmail({ ...base, subjects: [...base.subjects, { subject: "Physics", status: "ABSENT", percent: null, grade: null }] });
    expect(e.subject).toBe("End of Term 3 results: Amina Hassan");
    expect(e.body).toContain("Mathematics: 61% (B-)");
    expect(e.body).toContain("Biology: not taken");
    expect(e.body).toContain("Physics: absent");
    expect(e.body).toContain("Position: 3 out of 40");
  });
});

describe("Africa's Talking response", () => {
  it("treats status codes 100-102 as success", () => {
    const ok = { SMSMessageData: { Recipients: [{ statusCode: 101, status: "Success", messageId: "ATXid_1" }] } };
    expect(parseAfricasTalking(ok)).toEqual({ status: "SENT", providerRef: "ATXid_1" });
  });
  it("reports a rejected recipient", () => {
    const bad = { SMSMessageData: { Recipients: [{ statusCode: 403, status: "InvalidPhoneNumber" }] } };
    expect(parseAfricasTalking(bad)).toEqual({ status: "FAILED", error: "InvalidPhoneNumber" });
  });
  it("reports an empty response", () => {
    expect(parseAfricasTalking({ SMSMessageData: { Message: "InsufficientBalance", Recipients: [] } })).toEqual({ status: "FAILED", error: "InsufficientBalance" });
    expect(parseAfricasTalking(null).status).toBe("FAILED");
  });
});

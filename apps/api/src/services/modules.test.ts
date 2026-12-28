import { describe, expect, it } from "vitest";
import { MODULES, cleanDisabled, moduleForPath } from "./modules.js";

describe("module catalogue", () => {
  it("has unique ids", () => {
    const ids = MODULES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("maps API paths to the module that owns them", () => {
    expect(moduleForPath("/api/forms/class-analysis?examId=1")?.id).toBe("analysis");
    expect(moduleForPath("/api/analytics/trends")?.id).toBe("analysis");
    expect(moduleForPath("/api/exams/abc123/report-cards")?.id).toBe("report_cards");
    expect(moduleForPath("/api/forms/report-forms?x=1")?.id).toBe("report_cards");
    expect(moduleForPath("/api/exams/term-report")?.id).toBe("term_reports");
    expect(moduleForPath("/api/forms/records/stu1/term1")?.id).toBe("records");
    expect(moduleForPath("/api/reports/7/submit")?.id).toBe("teacher_reports");
    expect(moduleForPath("/api/messages/results/send")?.id).toBe("guardian_messages");
    expect(moduleForPath("/api/setup/promotion")?.id).toBe("promotion");
    expect(moduleForPath("/api/assistant/chat")?.id).toBe("assistant");
    expect(moduleForPath("/api/timetable/stream/abc")?.id).toBe("timetable");
    expect(moduleForPath("/api/timetable")?.id).toBe("timetable");
    expect(moduleForPath("/api/fees/payments")?.id).toBe("fees");
    expect(moduleForPath("/api/fees/learner/abc")?.id).toBe("fees");
    expect(moduleForPath("/api/boarding/exeats/abc/action")?.id).toBe("boarding");
    expect(moduleForPath("/api/boarding")?.id).toBe("boarding");
  });

  it("never gates the core product", () => {
    for (const p of [
      "/api/students",
      "/api/exams",
      "/api/exams/abc/results",
      "/api/exams/abc/status",
      "/api/marks/sheet",
      "/api/setup/overview",
      "/api/setup/teachers",
      "/api/dashboard/overview",
      "/api/auth/me",
    ]) {
      expect(moduleForPath(p)).toBeNull();
    }
  });

  it("does not confuse similar prefixes", () => {
    expect(moduleForPath("/api/reportsarchive")).toBeNull();
    expect(moduleForPath("/api/messagesx")).toBeNull();
  });

  it("drops unknown ids and duplicates", () => {
    expect(cleanDisabled(["analysis", "nope", "analysis", "promotion"])).toEqual(["analysis", "promotion"]);
  });
});

describe("moduleForPath case handling", () => {
  it("matches the same module whatever the letter case of the URL", () => {
    expect(moduleForPath("/api/fees/summary")?.id).toBeDefined();
    expect(moduleForPath("/API/Fees/summary")?.id).toBe(moduleForPath("/api/fees/summary")?.id);
  });
});

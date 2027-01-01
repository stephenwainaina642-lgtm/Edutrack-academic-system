import { describe, expect, it } from "vitest";
import { MODULE_IDS } from "./modules.js";
import { PLANS, audienceOf, disabledForPlan, isCustomised, planById, planSummary, plansFor } from "./plans.js";

const solo = planById("teacher_solo")!;

describe("plan catalogue", () => {
  it("only names modules that exist, each once", () => {
    for (const p of PLANS) {
      expect(new Set(p.modules).size).toBe(p.modules.length);
      for (const id of p.modules) expect(MODULE_IDS).toContain(id);
    }
  });

  it("has unique plan ids and both audiences covered", () => {
    expect(new Set(PLANS.map((p) => p.id)).size).toBe(PLANS.length);
    expect(plansFor("SCHOOL").length).toBeGreaterThanOrEqual(2);
    expect(plansFor("TEACHER").length).toBeGreaterThanOrEqual(2);
  });

  it("grows step by step: each school plan includes the one below it", () => {
    const [starter, standard, premium] = ["school_starter", "school_standard", "school_premium"].map((id) => planById(id)!.modules);
    expect(starter.every((m) => standard.includes(m))).toBe(true);
    expect(standard.every((m) => premium.includes(m))).toBe(true);
    expect(premium.length).toBe(MODULE_IDS.length);
  });

  it("Pro includes everything in Solo", () => {
    expect(solo.modules.every((m) => planById("teacher_pro")!.modules.includes(m))).toBe(true);
  });

  it("keeps a teacher off the school-only modules", () => {
    for (const p of plansFor("TEACHER")) {
      for (const m of ["fees", "boarding", "timetable", "teacher_reports"]) expect(p.modules).not.toContain(m);
    }
  });

  it("Solo switches off exactly what personal workspaces had switched off before plans existed", () => {
    const before = ["teacher_reports", "guardian_messages", "fees", "boarding", "timetable", "assistant"];
    expect([...disabledForPlan(solo)].sort()).toEqual([...before].sort());
  });
});

describe("plan helpers", () => {
  it("finds a plan, and returns null for unknown or missing ids", () => {
    expect(planById("school_standard")?.label).toBe("Standard");
    expect(planById("nope")).toBeNull();
    expect(planById(null)).toBeNull();
  });

  it("maps account type to audience", () => {
    expect(audienceOf("INDEPENDENT_TEACHER")).toBe("TEACHER");
    expect(audienceOf("SCHOOL")).toBe("SCHOOL");
    expect(audienceOf(undefined)).toBe("SCHOOL");
  });

  it("notices when modules were changed by hand", () => {
    const off = disabledForPlan(solo);
    expect(isCustomised(solo, off)).toBe(false);
    expect(isCustomised(solo, off.filter((m) => m !== "assistant"))).toBe(true);
    expect(isCustomised(null, ["fees"])).toBe(false);
  });

  it("summarises from the modules actually on, not from the plan name", () => {
    const s = planSummary("school_starter", disabledForPlan(planById("school_starter")!).filter((m) => m !== "fees"));
    expect(s.plan?.label).toBe("Starter");
    expect(s.customised).toBe(true);
    expect(s.included.map((m) => m.id)).toContain("fees");
    expect(s.locked.map((m) => m.id)).not.toContain("fees");
    expect(s.included.length + s.locked.length).toBe(MODULE_IDS.length);
  });

  it("an account with no plan and nothing switched off has everything", () => {
    const s = planSummary(null, []);
    expect(s.plan).toBeNull();
    expect(s.customised).toBe(false);
    expect(s.locked).toEqual([]);
    expect(s.included.length).toBe(MODULE_IDS.length);
  });
});

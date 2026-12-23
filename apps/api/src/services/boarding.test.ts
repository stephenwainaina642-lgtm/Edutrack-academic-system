import { describe, expect, it } from "vitest";
import { exeatProblem, isOverdue, needsLeadership, nextExeatStatus, placementProblem } from "./boarding.js";

const boys = { name: "Kilimanjaro", gender: "BOYS", capacity: 2, active: true };
const girls = { name: "Mara", gender: "GIRLS", capacity: 2, active: true };
const mixed = { name: "Annex", gender: "MIXED", capacity: 2, active: true };
const boy = { gender: "M", residence: "BOARDING" };
const girl = { gender: "F", residence: "BOARDING" };

describe("placementProblem", () => {
  it("accepts a boarder of the right gender when there is space", () => {
    expect(placementProblem({ dorm: boys, occupied: 1, learner: boy })).toBeNull();
    expect(placementProblem({ dorm: girls, occupied: 0, learner: girl })).toBeNull();
  });

  it("keeps boys and girls apart", () => {
    expect(placementProblem({ dorm: boys, occupied: 0, learner: girl })).toMatch(/boys' dormitory/);
    expect(placementProblem({ dorm: girls, occupied: 0, learner: boy })).toMatch(/girls' dormitory/);
  });

  it("allows either gender in a mixed dormitory, even with no gender recorded", () => {
    expect(placementProblem({ dorm: mixed, occupied: 0, learner: girl })).toBeNull();
    expect(placementProblem({ dorm: mixed, occupied: 0, learner: { gender: null, residence: "BOARDING" } })).toBeNull();
  });

  it("asks for a gender before placing in a single-sex dormitory", () => {
    expect(placementProblem({ dorm: boys, occupied: 0, learner: { gender: null, residence: "BOARDING" } })).toMatch(/gender/);
  });

  it("refuses a full or closed dormitory", () => {
    expect(placementProblem({ dorm: boys, occupied: 2, learner: boy })).toMatch(/full/);
    expect(placementProblem({ dorm: { ...boys, active: false }, occupied: 0, learner: boy })).toMatch(/closed/);
  });

  it("refuses day scholars and learners with no residence recorded", () => {
    expect(placementProblem({ dorm: boys, occupied: 0, learner: { gender: "M", residence: "DAY" } })).toMatch(/Only boarders/);
    expect(placementProblem({ dorm: boys, occupied: 0, learner: { gender: "M", residence: null } })).toMatch(/Only boarders/);
  });
});

describe("exeatProblem", () => {
  const now = new Date("2026-03-10T08:00:00Z");
  const t = (s: string) => new Date(s);

  it("accepts a sensible leave", () => {
    expect(exeatProblem({ leaveAt: t("2026-03-12T08:00:00Z"), returnBy: t("2026-03-14T17:00:00Z"), now })).toBeNull();
  });

  it("rejects a return before the leaving time", () => {
    expect(exeatProblem({ leaveAt: t("2026-03-12T08:00:00Z"), returnBy: t("2026-03-11T08:00:00Z"), now })).toMatch(/after the leaving/);
    expect(exeatProblem({ leaveAt: t("2026-03-12T08:00:00Z"), returnBy: t("2026-03-12T08:00:00Z"), now })).toMatch(/after the leaving/);
  });

  it("rejects very long leaves and returns already in the past", () => {
    expect(exeatProblem({ leaveAt: t("2026-03-12T08:00:00Z"), returnBy: t("2026-05-12T08:00:00Z"), now })).toMatch(/30 days/);
    expect(exeatProblem({ leaveAt: t("2026-03-01T08:00:00Z"), returnBy: t("2026-03-02T08:00:00Z"), now })).toMatch(/passed/);
  });

  it("rejects invalid dates", () => {
    expect(exeatProblem({ leaveAt: new Date("nope"), returnBy: t("2026-03-12T08:00:00Z"), now })).toMatch(/valid/);
  });
});

describe("exeat workflow", () => {
  it("follows the normal path", () => {
    expect(nextExeatStatus("PENDING", "approve")).toBe("APPROVED");
    expect(nextExeatStatus("APPROVED", "out")).toBe("OUT");
    expect(nextExeatStatus("OUT", "returned")).toBe("RETURNED");
  });

  it("allows declining and cancelling before the learner leaves", () => {
    expect(nextExeatStatus("PENDING", "reject")).toBe("REJECTED");
    expect(nextExeatStatus("PENDING", "cancel")).toBe("CANCELLED");
    expect(nextExeatStatus("APPROVED", "cancel")).toBe("CANCELLED");
  });

  it("does not allow skipping steps or reopening finished requests", () => {
    expect(nextExeatStatus("PENDING", "out")).toBeNull();
    expect(nextExeatStatus("PENDING", "returned")).toBeNull();
    expect(nextExeatStatus("OUT", "cancel")).toBeNull();
    expect(nextExeatStatus("RETURNED", "approve")).toBeNull();
    expect(nextExeatStatus("REJECTED", "approve")).toBeNull();
    expect(nextExeatStatus("CANCELLED", "out")).toBeNull();
  });

  it("leaves approval to leadership", () => {
    expect(needsLeadership("approve")).toBe(true);
    expect(needsLeadership("reject")).toBe(true);
    expect(needsLeadership("out")).toBe(false);
    expect(needsLeadership("returned")).toBe(false);
  });

  it("flags only learners who are out and past their return time", () => {
    const now = new Date("2026-03-14T18:00:00Z");
    const late = new Date("2026-03-14T17:00:00Z");
    const later = new Date("2026-03-15T17:00:00Z");
    expect(isOverdue({ status: "OUT", returnBy: late }, now)).toBe(true);
    expect(isOverdue({ status: "OUT", returnBy: later }, now)).toBe(false);
    expect(isOverdue({ status: "RETURNED", returnBy: late }, now)).toBe(false);
    expect(isOverdue({ status: "APPROVED", returnBy: late }, now)).toBe(false);
  });
});

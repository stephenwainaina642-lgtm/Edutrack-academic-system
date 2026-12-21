import { describe, expect, it } from "vitest";
import {
  DEFAULT_PERIODS,
  generateTimetable,
  isValidTime,
  overlappingPeriods,
  periodProblem,
  toMinutes,
} from "./timetable.js";

describe("period rules", () => {
  it("accepts HH:MM times only", () => {
    expect(isValidTime("08:00")).toBe(true);
    expect(isValidTime("23:59")).toBe(true);
    expect(isValidTime("8:00")).toBe(false);
    expect(isValidTime("24:00")).toBe(false);
    expect(isValidTime("08:60")).toBe(false);
  });

  it("converts to minutes", () => {
    expect(toMinutes("08:40")).toBe(520);
  });

  it("flags a period that ends before it starts", () => {
    expect(periodProblem({ startTime: "09:00", endTime: "08:00" })).toMatch(/end after/);
    expect(periodProblem({ startTime: "09:00", endTime: "09:00" })).toMatch(/end after/);
    expect(periodProblem({ startTime: "08:00", endTime: "08:40" })).toBeNull();
    expect(periodProblem({ startTime: "8am", endTime: "9am" })).toMatch(/Times/);
  });

  it("finds overlapping periods but allows back to back ones", () => {
    expect(
      overlappingPeriods([
        { name: "A", startTime: "08:00", endTime: "08:40" },
        { name: "B", startTime: "08:40", endTime: "09:20" },
      ]),
    ).toBeNull();
    expect(
      overlappingPeriods([
        { name: "A", startTime: "08:00", endTime: "08:40" },
        { name: "B", startTime: "08:30", endTime: "09:10" },
      ]),
    ).toEqual(["A", "B"]);
  });

  it("ships a default day that has no overlaps or bad times", () => {
    expect(overlappingPeriods(DEFAULT_PERIODS)).toBeNull();
    for (const p of DEFAULT_PERIODS) expect(periodProblem(p)).toBeNull();
    expect(DEFAULT_PERIODS.filter((p) => p.isBreak)).toHaveLength(2);
  });
});

const days = [1, 2, 3, 4, 5];
const periodIds = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];

function clashes(placements: { streamId: string; teacherId: string; periodId: string; day: number }[]) {
  const c = new Set<string>();
  const t = new Set<string>();
  for (const p of placements) {
    const ck = `${p.streamId}|${p.periodId}|${p.day}`;
    const tk = `${p.teacherId}|${p.periodId}|${p.day}`;
    if (c.has(ck) || t.has(tk)) return true;
    c.add(ck);
    t.add(tk);
  }
  return false;
}

describe("generateTimetable", () => {
  it("places every lesson with no class or teacher clash", () => {
    const requirements = [
      { streamId: "A", subjectId: "math", teacherId: "t1", lessons: 5 },
      { streamId: "A", subjectId: "eng", teacherId: "t2", lessons: 5 },
      { streamId: "B", subjectId: "math", teacherId: "t1", lessons: 5 },
      { streamId: "B", subjectId: "eng", teacherId: "t2", lessons: 5 },
    ];
    const r = generateTimetable({ requirements, periodIds, days, occupied: [] });
    expect(r.placements).toHaveLength(20);
    expect(r.unplaced).toEqual([]);
    expect(clashes(r.placements)).toBe(false);
  });

  it("spreads a subject across days instead of stacking it", () => {
    const r = generateTimetable({
      requirements: [{ streamId: "A", subjectId: "math", teacherId: "t1", lessons: 5 }],
      periodIds,
      days,
      occupied: [],
    });
    const used = new Set(r.placements.map((p) => p.day));
    expect(used.size).toBe(5);
  });

  it("respects lessons that are already on the timetable", () => {
    const occupied = [{ streamId: "A", periodId: "p1", day: 1, teacherId: "t9" }];
    const r = generateTimetable({
      requirements: [{ streamId: "A", subjectId: "math", teacherId: "t1", lessons: 40 }],
      periodIds,
      days,
      occupied,
    });
    expect(r.placements.some((p) => p.periodId === "p1" && p.day === 1)).toBe(false);
    expect(r.placements).toHaveLength(39);
    expect(r.unplaced).toEqual([{ streamId: "A", subjectId: "math", teacherId: "t1", missing: 1 }]);
  });

  it("never double books a teacher who teaches two classes", () => {
    const occupied = [{ streamId: "Z", periodId: "p1", day: 1, teacherId: "t1" }];
    const r = generateTimetable({
      requirements: [
        { streamId: "A", subjectId: "math", teacherId: "t1", lessons: 3 },
        { streamId: "B", subjectId: "math", teacherId: "t1", lessons: 3 },
      ],
      periodIds: ["p1"],
      days: [1, 2],
      occupied,
    });
    // only day 2 period 1 is free for t1, so one lesson fits and five are reported
    expect(r.placements).toHaveLength(1);
    expect(r.unplaced.reduce((n, u) => n + u.missing, 0)).toBe(5);
    expect(clashes(r.placements)).toBe(false);
  });

  it("reports teachers who are asked for more lessons than the week has", () => {
    const r = generateTimetable({
      requirements: [
        { streamId: "A", subjectId: "math", teacherId: "t1", lessons: 3 },
        { streamId: "B", subjectId: "math", teacherId: "t1", lessons: 3 },
      ],
      periodIds: ["p1", "p2"],
      days: [1, 2],
      occupied: [],
    });
    expect(r.placements).toHaveLength(4);
    expect(r.unplaced.reduce((n, u) => n + u.missing, 0)).toBe(2);
  });

  it("is deterministic", () => {
    const requirements = [
      { streamId: "A", subjectId: "math", teacherId: "t1", lessons: 4 },
      { streamId: "A", subjectId: "eng", teacherId: "t2", lessons: 4 },
    ];
    const a = generateTimetable({ requirements, periodIds, days, occupied: [] });
    const b = generateTimetable({ requirements, periodIds, days, occupied: [] });
    expect(a).toEqual(b);
  });

  it("ignores requirements with no lessons", () => {
    const r = generateTimetable({
      requirements: [{ streamId: "A", subjectId: "math", teacherId: "t1", lessons: 0 }],
      periodIds,
      days,
      occupied: [],
    });
    expect(r.placements).toEqual([]);
    expect(r.unplaced).toEqual([]);
  });
});

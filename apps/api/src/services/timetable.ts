/**
 * Timetable rules that need no database: period validation, default school day and a greedy
 * generator. The generator never moves lessons that are already on the timetable; it only fills
 * empty slots and reports what it could not place.
 */

export interface PeriodDef {
  number: number;
  name: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
}

export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] as const;

export const DEFAULT_PERIODS: PeriodDef[] = [
  { number: 1, name: "Lesson 1", startTime: "08:00", endTime: "08:40", isBreak: false },
  { number: 2, name: "Lesson 2", startTime: "08:40", endTime: "09:20", isBreak: false },
  { number: 3, name: "Lesson 3", startTime: "09:20", endTime: "10:00", isBreak: false },
  { number: 4, name: "Short break", startTime: "10:00", endTime: "10:30", isBreak: true },
  { number: 5, name: "Lesson 4", startTime: "10:30", endTime: "11:10", isBreak: false },
  { number: 6, name: "Lesson 5", startTime: "11:10", endTime: "11:50", isBreak: false },
  { number: 7, name: "Lesson 6", startTime: "11:50", endTime: "12:30", isBreak: false },
  { number: 8, name: "Lesson 7", startTime: "12:30", endTime: "13:10", isBreak: false },
  { number: 9, name: "Lunch", startTime: "13:10", endTime: "14:00", isBreak: true },
  { number: 10, name: "Lesson 8", startTime: "14:00", endTime: "14:40", isBreak: false },
  { number: 11, name: "Lesson 9", startTime: "14:40", endTime: "15:20", isBreak: false },
];

export function isValidTime(t: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

export function toMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

/** Returns a plain-language problem with a period, or null when it is fine. */
export function periodProblem(p: { startTime: string; endTime: string }): string | null {
  if (!isValidTime(p.startTime) || !isValidTime(p.endTime)) return "Times must look like 08:00.";
  if (toMinutes(p.endTime) <= toMinutes(p.startTime)) return "A period must end after it starts.";
  return null;
}

/** Returns the names of two periods that overlap in time, or null. */
export function overlappingPeriods(
  periods: { id?: string; name: string; startTime: string; endTime: string }[],
): [string, string] | null {
  const sorted = [...periods].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
  for (let i = 1; i < sorted.length; i++) {
    if (toMinutes(sorted[i].startTime) < toMinutes(sorted[i - 1].endTime)) {
      return [sorted[i - 1].name, sorted[i].name];
    }
  }
  return null;
}

export interface Requirement {
  streamId: string;
  subjectId: string;
  teacherId: string;
  lessons: number;
}

export interface Occupied {
  streamId: string;
  periodId: string;
  day: number;
  teacherId: string;
}

export interface Placement {
  streamId: string;
  periodId: string;
  day: number;
  subjectId: string;
  teacherId: string;
}

export interface Unplaced {
  streamId: string;
  subjectId: string;
  teacherId: string;
  missing: number;
}

export interface GenerateInput {
  requirements: Requirement[];
  /** Teaching periods in the order they happen in the day (breaks excluded). */
  periodIds: string[];
  days: number[];
  occupied: Occupied[];
}

export interface GenerateResult {
  placements: Placement[];
  unplaced: Unplaced[];
}

/**
 * Greedy placement. Busiest teachers go first because they are the hardest to fit. For each lesson
 * it picks the free slot where the class has the fewest lessons that day, and where the same
 * subject is not already taught that day, so subjects spread across the week.
 */
export function generateTimetable(input: GenerateInput): GenerateResult {
  const { periodIds, days } = input;
  const classBusy = new Set<string>();
  const teacherBusy = new Set<string>();
  const key = (a: string, p: string, d: number) => `${a}|${p}|${d}`;
  for (const o of input.occupied) {
    classBusy.add(key(o.streamId, o.periodId, o.day));
    teacherBusy.add(key(o.teacherId, o.periodId, o.day));
  }

  const teacherLoad = new Map<string, number>();
  for (const r of input.requirements) {
    teacherLoad.set(r.teacherId, (teacherLoad.get(r.teacherId) ?? 0) + r.lessons);
  }
  const ordered = input.requirements
    .filter((r) => r.lessons > 0)
    .sort(
      (a, b) =>
        (teacherLoad.get(b.teacherId) ?? 0) - (teacherLoad.get(a.teacherId) ?? 0) ||
        b.lessons - a.lessons ||
        a.streamId.localeCompare(b.streamId) ||
        a.subjectId.localeCompare(b.subjectId),
    );

  const placements: Placement[] = [];
  const unplaced: Unplaced[] = [];
  const classDayCount = new Map<string, number>();
  const subjectDayCount = new Map<string, number>();
  for (const o of input.occupied) {
    const k = `${o.streamId}|${o.day}`;
    classDayCount.set(k, (classDayCount.get(k) ?? 0) + 1);
  }

  for (const r of ordered) {
    let missing = 0;
    for (let n = 0; n < r.lessons; n++) {
      let best: { periodId: string; day: number; score: number } | null = null;
      for (const day of days) {
        for (let pi = 0; pi < periodIds.length; pi++) {
          const periodId = periodIds[pi];
          if (classBusy.has(key(r.streamId, periodId, day))) continue;
          if (teacherBusy.has(key(r.teacherId, periodId, day))) continue;
          const sameSubjectToday = subjectDayCount.get(`${r.streamId}|${r.subjectId}|${day}`) ?? 0;
          const classToday = classDayCount.get(`${r.streamId}|${day}`) ?? 0;
          const score = sameSubjectToday * 1000 + classToday * 10 + pi * 0.01 + day * 0.001;
          if (!best || score < best.score) best = { periodId, day, score };
        }
      }
      if (!best) {
        missing++;
        continue;
      }
      classBusy.add(key(r.streamId, best.periodId, best.day));
      teacherBusy.add(key(r.teacherId, best.periodId, best.day));
      const ck = `${r.streamId}|${best.day}`;
      classDayCount.set(ck, (classDayCount.get(ck) ?? 0) + 1);
      const sk = `${r.streamId}|${r.subjectId}|${best.day}`;
      subjectDayCount.set(sk, (subjectDayCount.get(sk) ?? 0) + 1);
      placements.push({
        streamId: r.streamId,
        periodId: best.periodId,
        day: best.day,
        subjectId: r.subjectId,
        teacherId: r.teacherId,
      });
    }
    if (missing > 0) unplaced.push({ streamId: r.streamId, subjectId: r.subjectId, teacherId: r.teacherId, missing });
  }
  return { placements, unplaced };
}

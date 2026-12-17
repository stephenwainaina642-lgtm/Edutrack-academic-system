// Pure grading and ranking engine. No database access so it is easy to test.

export type MarkStatus = "PRESENT" | "ABSENT" | "EXEMPT" | "MISSING";
export type RoundingMode = "HALF_UP" | "HALF_EVEN" | "FLOOR" | "CEIL";
export type RankingPolicy = "COMPETITION" | "DENSE" | "NONE";

export interface Boundary {
  grade: string;
  minPercent: number; // inclusive lower bound
  points?: number | null;
  descriptor?: string | null;
}

export interface MarkInput {
  score: number | null;
  status: MarkStatus;
  maxMarks: number;
  weight?: number;
}

export function roundValue(value: number, decimals: number, mode: RoundingMode): number {
  const f = 10 ** decimals;
  const x = value * f;
  let r: number;
  switch (mode) {
    case "FLOOR":
      r = Math.floor(x + 1e-9);
      break;
    case "CEIL":
      r = Math.ceil(x - 1e-9);
      break;
    case "HALF_EVEN": {
      const fl = Math.floor(x);
      const diff = x - fl;
      if (Math.abs(diff - 0.5) < 1e-9) r = fl % 2 === 0 ? fl : fl + 1;
      else r = Math.round(x);
      break;
    }
    case "HALF_UP":
    default:
      r = Math.floor(x + 0.5 + 1e-9);
  }
  return r / f;
}

/** Percentage for one mark, or null when it must not count (absent/exempt/missing). */
export function percentOf(mark: MarkInput): number | null {
  if (mark.status !== "PRESENT" || mark.score === null) return null;
  if (mark.maxMarks <= 0) return null;
  return (mark.score / mark.maxMarks) * 100;
}

export function gradeFor(percent: number, boundaries: Boundary[]): Boundary | null {
  const sorted = [...boundaries].sort((a, b) => b.minPercent - a.minPercent);
  return sorted.find((b) => percent >= b.minPercent) ?? null;
}

export interface Validation {
  ok: boolean;
  error?: string;
}

/** Validates a single mark entry, preserving absent/exempt/missing distinctions. */
export function validateMark(input: {
  score: number | null | undefined;
  status: MarkStatus;
  maxMarks: number;
}): Validation {
  const { score, status, maxMarks } = input;
  if (status === "PRESENT") {
    if (score === null || score === undefined || Number.isNaN(score)) {
      return { ok: false, error: "A score is required when status is PRESENT" };
    }
    if (score < 0) return { ok: false, error: "Score cannot be negative" };
    if (score > maxMarks) return { ok: false, error: `Score exceeds maximum of ${maxMarks}` };
    return { ok: true };
  }
  if (score !== null && score !== undefined) {
    return { ok: false, error: `Status ${status} must not carry a score` };
  }
  return { ok: true };
}

export interface SubjectResult {
  percent: number | null;
  grade: string | null;
  points: number | null;
  descriptor: string | null;
}

export function subjectResult(
  mark: MarkInput,
  boundaries: Boundary[],
  decimals: number,
  rounding: RoundingMode,
): SubjectResult {
  const p = percentOf(mark);
  if (p === null) return { percent: null, grade: null, points: null, descriptor: null };
  const rounded = roundValue(p, decimals, rounding);
  const b = gradeFor(rounded, boundaries);
  return {
    percent: rounded,
    grade: b?.grade ?? null,
    points: b?.points ?? null,
    descriptor: b?.descriptor ?? null,
  };
}

/** Weighted mean percentage across subjects; ignores subjects that do not count. */
export function weightedMeanPercent(marks: MarkInput[]): number | null {
  let total = 0;
  let weights = 0;
  for (const m of marks) {
    const p = percentOf(m);
    if (p === null) continue;
    const w = m.weight ?? 1;
    total += p * w;
    weights += w;
  }
  return weights === 0 ? null : total / weights;
}

export interface Rankable {
  id: string;
  value: number | null;
}

/** Ranks descending by value. Students with null values are unranked. */
export function rank(items: Rankable[], policy: RankingPolicy): Map<string, number | null> {
  const out = new Map<string, number | null>();
  if (policy === "NONE") {
    items.forEach((i) => out.set(i.id, null));
    return out;
  }
  const ranked = items
    .filter((i): i is { id: string; value: number } => i.value !== null)
    .sort((a, b) => b.value - a.value);
  items.filter((i) => i.value === null).forEach((i) => out.set(i.id, null));

  let position = 0;
  let current = 0;
  let last: number | null = null;
  ranked.forEach((item, idx) => {
    if (last === null || item.value !== last) {
      position = policy === "COMPETITION" ? idx + 1 : position + 1;
      current = position;
      last = item.value;
    }
    out.set(item.id, current);
  });
  return out;
}

export interface Summary {
  count: number;
  mean: number | null;
  highest: number | null;
  lowest: number | null;
  passRate: number | null; // share of counted learners at or above passMark
}

export function summarise(percents: (number | null)[], passMark = 50): Summary {
  const vals = percents.filter((p): p is number => p !== null);
  if (vals.length === 0) {
    return { count: 0, mean: null, highest: null, lowest: null, passRate: null };
  }
  const sum = vals.reduce((a, b) => a + b, 0);
  return {
    count: vals.length,
    mean: sum / vals.length,
    highest: Math.max(...vals),
    lowest: Math.min(...vals),
    passRate: vals.filter((v) => v >= passMark).length / vals.length,
  };
}

/** Default KCSE grade scale (12-point system). */
export const KCSE_DEFAULT_BOUNDARIES: Boundary[] = [
  { grade: "A", minPercent: 80, points: 12 },
  { grade: "A-", minPercent: 75, points: 11 },
  { grade: "B+", minPercent: 70, points: 10 },
  { grade: "B", minPercent: 65, points: 9 },
  { grade: "B-", minPercent: 60, points: 8 },
  { grade: "C+", minPercent: 55, points: 7 },
  { grade: "C", minPercent: 50, points: 6 },
  { grade: "C-", minPercent: 45, points: 5 },
  { grade: "D+", minPercent: 40, points: 4 },
  { grade: "D", minPercent: 35, points: 3 },
  { grade: "D-", minPercent: 30, points: 2 },
  { grade: "E", minPercent: 0, points: 1 },
];

/** Default CBE four-level scale with competency descriptors. */
export const CBE_DEFAULT_BOUNDARIES: Boundary[] = [
  { grade: "EE", minPercent: 75, points: 4, descriptor: "Exceeding Expectations" },
  { grade: "ME", minPercent: 50, points: 3, descriptor: "Meeting Expectations" },
  { grade: "AE", minPercent: 25, points: 2, descriptor: "Approaching Expectations" },
  { grade: "BE", minPercent: 0, points: 1, descriptor: "Below Expectations" },
];

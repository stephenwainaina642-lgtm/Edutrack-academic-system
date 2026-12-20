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

// ---- Papers and CATs --------------------------------------------------------------------------

export interface ComponentDef {
  name: string;
  max: number; // maximum for this paper/CAT, e.g. 80
  weight: number; // relative share of the subject mark, e.g. 0.5 or 50
}

export interface ComponentEntry {
  name: string;
  score: number | null;
  status: MarkStatus;
}

export interface CombinedMark {
  status: MarkStatus;
  score: number | null; // out of the subject's maxMarks
  error?: string;
}

/**
 * Combines paper/CAT entries into one subject mark.
 * - Any component not yet entered keeps the subject "not entered" (partial entry is allowed).
 * - All components present: weighted mean of each component's share, scaled to maxMarks.
 * - All absent, or all exempt: the subject takes that status.
 * - A mix of present and absent/exempt is rejected, so the system never decides on its own
 *   whether an absent paper counts as zero. Enter 0 explicitly if that is the intent.
 */
export function combineComponents(defs: ComponentDef[], entries: ComponentEntry[], maxMarks: number): CombinedMark {
  const byName = new Map(entries.map((e) => [e.name, e]));
  for (const e of entries) {
    if (!defs.some((d) => d.name === e.name)) {
      return { status: "MISSING", score: null, error: `Unknown component "${e.name}"` };
    }
  }

  const resolved = defs.map((d) => ({ def: d, entry: byName.get(d.name) ?? { name: d.name, score: null, status: "MISSING" as MarkStatus } }));
  for (const { def, entry } of resolved) {
    if (entry.status === "MISSING") continue;
    const v = validateMark({ score: entry.score, status: entry.status, maxMarks: def.max });
    if (!v.ok) return { status: "MISSING", score: null, error: `${def.name}: ${v.error}` };
  }

  if (resolved.some((r) => r.entry.status === "MISSING")) return { status: "MISSING", score: null };

  const statuses = new Set(resolved.map((r) => r.entry.status));
  if (statuses.size > 1) {
    return {
      status: "MISSING",
      score: null,
      error: "Some papers are absent or exempt and others have scores. Enter 0 for a paper that should count as zero, or mark every paper the same.",
    };
  }
  const only = [...statuses][0];
  if (only === "ABSENT" || only === "EXEMPT") return { status: only, score: null };

  const totalWeight = defs.reduce((a, d) => a + d.weight, 0);
  if (totalWeight <= 0) return { status: "MISSING", score: null, error: "Component weights must add up to more than 0" };
  const share = resolved.reduce((a, { def, entry }) => a + (def.weight * (entry.score as number)) / def.max, 0) / totalWeight;
  return { status: "PRESENT", score: Math.round(share * maxMarks * 100) / 100 };
}

/** Parses the stored components definition from an ExamSubject, ignoring anything malformed. */
export function parseComponentDefs(raw: unknown): ComponentDef[] {
  if (!Array.isArray(raw)) return [];
  const out: ComponentDef[] = [];
  for (const c of raw) {
    if (c && typeof c === "object") {
      const { name, max, weight } = c as Record<string, unknown>;
      if (typeof name === "string" && typeof max === "number" && max > 0 && typeof weight === "number" && weight > 0) {
        out.push({ name, max, weight });
      }
    }
  }
  return out;
}

// ---- One learner, one exam ----------------------------------------------------------------------

export interface ScaleConfig {
  boundaries: Boundary[];
  decimals: number;
  rounding: RoundingMode;
  /** KCSE rule: the mean grade comes from the best seven subjects, in points. */
  bestSeven?: boolean;
}

export interface ExamMarkInput extends MarkInput {
  subject: string;
  code: string;
  /** Subject group (COMPULSORY, SCIENCE, ...). Only needed for the best-seven rule. */
  group?: string;
}

/** True for a scale that grades the mean in points from the best seven subjects (KCSE). */
export function usesBestSeven(scale: { meanMethod?: string | null; subjectRule?: string | null }): boolean {
  return scale.meanMethod === "POINTS" && scale.subjectRule === "BEST_SEVEN";
}

export interface LearnerExamScore {
  subjects: (ExamMarkInput & SubjectResult & { counted: boolean })[];
  meanPercent: number | null;
  meanGrade: string | null;
  meanDescriptor: string | null;
  /** Mean in points (best-seven rule only), to two decimals. */
  meanPoints: number | null;
  totalPoints: number;
  /** Best-seven rule only: how many subjects counted, and whether all seven places were filled. */
  bestSeven: { count: number; complete: boolean } | null;
}

/** Grades each subject for one learner and works out their mean, mean grade and total points. */
export function scoreStudentExam(marks: ExamMarkInput[], scale: ScaleConfig): LearnerExamScore {
  const graded = marks.map((m) => ({ ...m, ...subjectResult(m, scale.boundaries, scale.decimals, scale.rounding) }));
  const raw = weightedMeanPercent(marks);
  const meanPercent = raw === null ? null : roundValue(raw, scale.decimals, scale.rounding);

  if (scale.bestSeven) {
    const bs = bestSeven(graded.map((s) => ({ group: s.group ?? "OTHER", points: s.points, percent: s.percent })));
    const chosen = new Set(bs.selected);
    const boundary = bs.meanPoints === null ? null : gradeFromMeanPoints(bs.meanPoints, scale.boundaries);
    return {
      subjects: graded.map((s, i) => ({ ...s, counted: chosen.has(i) })),
      meanPercent,
      meanGrade: boundary?.grade ?? null,
      meanDescriptor: boundary?.descriptor ?? null,
      meanPoints: bs.meanPoints === null ? null : Math.round(bs.meanPoints * 100) / 100,
      totalPoints: bs.totalPoints,
      bestSeven: { count: bs.count, complete: bs.complete },
    };
  }

  const boundary = meanPercent === null ? null : gradeFor(meanPercent, scale.boundaries);
  return {
    subjects: graded.map((s) => ({ ...s, counted: s.points !== null })),
    meanPercent,
    meanGrade: boundary?.grade ?? null,
    meanDescriptor: boundary?.descriptor ?? null,
    meanPoints: boundary?.points ?? null,
    totalPoints: graded.reduce((a, s) => a + (s.points ?? 0), 0),
    bestSeven: null,
  };
}

// ---- Term averages across several exams ------------------------------------

export interface WeightedValue {
  value: number | null;
  weight: number;
}

/**
 * Weighted average that skips missing values and re-spreads their weight over the
 * rest. A learner absent from one exam is judged on the exams they sat; if they sat
 * none, the result is null (never zero).
 */
export function weightedAverage(items: WeightedValue[]): number | null {
  let total = 0;
  let weights = 0;
  for (const it of items) {
    if (it.value === null || !(it.weight > 0)) continue;
    total += it.value * it.weight;
    weights += it.weight;
  }
  return weights === 0 ? null : total / weights;
}

// ---- Level entry (pre-primary and lower primary) ----------------------------------------------

/** KNEC eight-level scale used for Grade 6 and junior school reporting. */
export const CBE_8_LEVEL_BOUNDARIES: Boundary[] = [
  { grade: "EE1", minPercent: 90, points: 8, descriptor: "Exceptional" },
  { grade: "EE2", minPercent: 75, points: 7, descriptor: "Very Good" },
  { grade: "ME1", minPercent: 58, points: 6, descriptor: "Good" },
  { grade: "ME2", minPercent: 41, points: 5, descriptor: "Fair" },
  { grade: "AE1", minPercent: 31, points: 4, descriptor: "Needs Improvement" },
  { grade: "AE2", minPercent: 21, points: 3, descriptor: "Below Average" },
  { grade: "BE1", minPercent: 11, points: 2, descriptor: "Well Below Average" },
  { grade: "BE2", minPercent: 0, points: 1, descriptor: "Minimal" },
];

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The percentage used to store a level someone picked (EE, ME, ...) instead of a mark: the
 * middle of that level's band. The grading engine then works on percentages as usual, and the
 * stored value always grades back to the level that was chosen.
 */
export function representativePercent(boundaries: Boundary[], grade: string): number | null {
  const sorted = [...boundaries].sort((a, b) => b.minPercent - a.minPercent);
  const i = sorted.findIndex((b) => b.grade === grade);
  if (i === -1) return null;
  const min = sorted[i].minPercent;
  const above = i === 0 ? 101 : sorted[i - 1].minPercent;
  const upper = above - Math.min(1, (above - min) / 2);
  return round2(min + (upper - min) / 2);
}

/** Score out of `maxMarks` that represents the chosen level, or null for an unknown level. */
export function levelScore(boundaries: Boundary[], grade: string, maxMarks: number): number | null {
  const pct = representativePercent(boundaries, grade);
  if (pct === null) return null;
  return round2((pct * maxMarks) / 100);
}

// ---- KCSE: best-seven mean grade ----------------------------------------------------------------
//
// A KCSE candidate's mean grade comes from seven subjects: English, Kiswahili and Mathematics,
// the best two sciences, the best humanity, and the best of whatever is left. Subjects the learner
// has no points for (absent, exempt, missing) are never counted, and are never treated as zero.

export interface BestSevenInput {
  /** COMPULSORY, SCIENCE, HUMANITY, APPLIED or OTHER. */
  group: string;
  points: number | null;
  percent: number | null;
}

export interface BestSevenResult {
  /** Positions in the input list of the subjects that count, in input order. */
  selected: number[];
  count: number;
  totalPoints: number;
  /** Unrounded: total points divided by the number of subjects counted. null when none count. */
  meanPoints: number | null;
  /** True only when all seven places could be filled. */
  complete: boolean;
}

const SEVEN = { COMPULSORY: 3, SCIENCE: 2, HUMANITY: 1 } as const;

export function bestSeven(subjects: BestSevenInput[]): BestSevenResult {
  const scored = subjects
    .map((s, i) => ({ ...s, i }))
    .filter((s) => s.points !== null)
    .sort((a, b) => (b.points as number) - (a.points as number) || (b.percent ?? -1) - (a.percent ?? -1) || a.i - b.i);

  const taken = new Set<number>();
  const take = (group: string, n: number) => {
    let got = 0;
    for (const s of scored) {
      if (got >= n) break;
      if (s.group !== group || taken.has(s.i)) continue;
      taken.add(s.i);
      got++;
    }
  };
  take("COMPULSORY", SEVEN.COMPULSORY);
  take("SCIENCE", SEVEN.SCIENCE);
  take("HUMANITY", SEVEN.HUMANITY);
  // The seventh place goes to the best subject not already counted, from any group.
  const next = scored.find((s) => !taken.has(s.i));
  if (next) taken.add(next.i);

  const selected = [...taken].sort((a, b) => a - b);
  const totalPoints = selected.reduce((a, i) => a + (subjects[i].points as number), 0);
  return {
    selected,
    count: selected.length,
    totalPoints,
    meanPoints: selected.length === 0 ? null : totalPoints / selected.length,
    complete: selected.length === 7,
  };
}

/**
 * Maps a mean in points to a grade: the mean is rounded to the nearest whole point
 * (11.5 to 12 is an A, 10.5 up to 11.5 an A-, and so on) and looked up on the scale.
 */
export function gradeFromMeanPoints(meanPoints: number, boundaries: Boundary[]): Boundary | null {
  const withPoints = boundaries.filter((b) => b.points !== null && b.points !== undefined);
  if (withPoints.length === 0) return null;
  const pts = withPoints.map((b) => b.points as number);
  const rounded = Math.min(Math.max(Math.floor(meanPoints + 0.5 + 1e-9), Math.min(...pts)), Math.max(...pts));
  const exact = withPoints.find((b) => b.points === rounded);
  if (exact) return exact;
  // A scale with gaps in its points: use the closest grade at or below.
  return [...withPoints].sort((a, b) => (b.points as number) - (a.points as number)).find((b) => (b.points as number) <= rounded) ?? null;
}

/**
 * One number that orders learners on the KCSE rule: mean points first, mean percent only to
 * break a tie. The percent part stays below 0.01, smaller than any gap between two different
 * means made from up to seven subjects (at least 1/49).
 */
export function kcseRankValue(meanPoints: number | null, meanPercent: number | null): number | null {
  if (meanPoints === null) return null;
  return meanPoints + (meanPercent ?? 0) / 10000;
}

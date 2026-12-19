import { gradeFor, rank, type Boundary, type RankingPolicy } from "./grading.js";

/** The slice of a learner's results that class analysis needs. */
export interface AnalysisRow {
  studentId: string;
  gender: string | null;
  meanPercent: number | null;
  meanGrade: string | null;
  subjects: { subject: string; code: string; percent: number | null }[];
}

export type GenderGroup = "Female" | "Male" | "Not stated";

/** Schools record gender as M/F, male/female or in capitals. Anything else is kept apart, not guessed. */
export function genderGroup(g: string | null | undefined): GenderGroup {
  const c = (g ?? "").trim().charAt(0).toUpperCase();
  if (c === "F") return "Female";
  if (c === "M") return "Male";
  return "Not stated";
}

const mean = (xs: number[]): number | null => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length);

export interface GroupStat {
  group: string;
  learners: number;
  mean: number | null;
  /** Group mean minus class mean, in percentage points. */
  difference: number | null;
  level: string | null;
}

export interface SubjectGenderRow {
  subject: string;
  code: string;
  female: number | null;
  male: number | null;
  class: number | null;
  femaleDifference: number | null;
  maleDifference: number | null;
}

export interface SubjectRankRow {
  position: number;
  subject: string;
  code: string;
  mean: number | null;
  level: string | null;
  /** Learners with a counted mark in this subject (absent, exempt and missing are left out). */
  counted: number;
}

export interface DistributionRow {
  group: string;
  counts: Record<string, number>;
  percents: Record<string, number>;
  total: number;
}

export interface ClassAnalysis {
  learners: number;
  classMean: number | null;
  classLevel: string | null;
  subjectRanking: SubjectRankRow[];
  genderOverall: GroupStat[];
  genderBySubject: SubjectGenderRow[];
  /** Grades from best to weakest, so tables and charts share one order. */
  levelOrder: string[];
  distribution: DistributionRow[];
  /** Learners with no overall result yet (nothing counted). */
  withoutResult: number;
}

/**
 * Class analysis in the shape Kenyan schools report it: subjects ranked by class mean, gender
 * compared with the class average overall and by subject, and how many learners sit at each
 * performance level by gender. Only counted marks enter an average, so a learner who was absent
 * never drags a subject or a group down.
 */
export function analyseClass(rows: AnalysisRow[], boundaries: Boundary[], policy: RankingPolicy = "COMPETITION"): ClassAnalysis {
  const levelOrder = [...boundaries].sort((a, b) => b.minPercent - a.minPercent).map((b) => b.grade);
  const levelOf = (m: number | null) => (m === null ? null : (gradeFor(m, boundaries)?.grade ?? null));

  const scored = rows.filter((r) => r.meanPercent !== null);
  const classMean = mean(scored.map((r) => r.meanPercent as number));

  // Subjects, best class mean first. Ties share a position, like learner ranks.
  const subjectKeys = new Map<string, { subject: string; code: string }>();
  for (const r of rows) for (const s of r.subjects) if (!subjectKeys.has(s.code)) subjectKeys.set(s.code, { subject: s.subject, code: s.code });
  const subjectStats = [...subjectKeys.values()].map((k) => {
    const values = rows.flatMap((r) => r.subjects.filter((s) => s.code === k.code && s.percent !== null).map((s) => s.percent as number));
    return { ...k, mean: mean(values), counted: values.length };
  });
  const positions = rank(
    subjectStats.map((s) => ({ id: s.code, value: s.mean })),
    policy === "NONE" ? "COMPETITION" : policy,
  );
  const subjectRanking: SubjectRankRow[] = subjectStats
    .map((s) => ({
      position: positions.get(s.code) ?? subjectStats.length,
      subject: s.subject,
      code: s.code,
      mean: s.mean,
      level: levelOf(s.mean),
      counted: s.counted,
    }))
    .sort((a, b) => a.position - b.position || a.subject.localeCompare(b.subject));

  // Gender overall
  const groups: GenderGroup[] = ["Female", "Male", "Not stated"];
  const groupRows = (g: GenderGroup) => rows.filter((r) => genderGroup(r.gender) === g);
  const present = groups.filter((g) => groupRows(g).length > 0);
  const genderOverall: GroupStat[] = present.map((g) => {
    const m = mean(groupRows(g).filter((r) => r.meanPercent !== null).map((r) => r.meanPercent as number));
    return {
      group: g,
      learners: groupRows(g).length,
      mean: m,
      difference: m === null || classMean === null ? null : m - classMean,
      level: levelOf(m),
    };
  });
  genderOverall.push({ group: "Class (overall)", learners: rows.length, mean: classMean, difference: classMean === null ? null : 0, level: levelOf(classMean) });

  // Gender by subject, in the same order as the subject ranking
  const subjectGroupMean = (code: string, g: GenderGroup | null) =>
    mean(
      rows
        .filter((r) => g === null || genderGroup(r.gender) === g)
        .flatMap((r) => r.subjects.filter((s) => s.code === code && s.percent !== null).map((s) => s.percent as number)),
    );
  const genderBySubject: SubjectGenderRow[] = subjectRanking.map((s) => {
    const f = subjectGroupMean(s.code, "Female");
    const m = subjectGroupMean(s.code, "Male");
    const c = s.mean;
    return {
      subject: s.subject,
      code: s.code,
      female: f,
      male: m,
      class: c,
      femaleDifference: f === null || c === null ? null : f - c,
      maleDifference: m === null || c === null ? null : m - c,
    };
  });

  // Level distribution
  const distFor = (group: string, list: AnalysisRow[]): DistributionRow => {
    const counts: Record<string, number> = Object.fromEntries(levelOrder.map((g) => [g, 0]));
    for (const r of list) if (r.meanGrade && r.meanGrade in counts) counts[r.meanGrade]++;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const percents = Object.fromEntries(levelOrder.map((g) => [g, total === 0 ? 0 : counts[g] / total]));
    return { group, counts, percents, total };
  };
  const distribution = [...present.map((g) => distFor(g, groupRows(g))), distFor("Class", rows)];

  return {
    learners: rows.length,
    classMean,
    classLevel: levelOf(classMean),
    subjectRanking,
    genderOverall,
    genderBySubject,
    levelOrder,
    distribution,
    withoutResult: rows.length - scored.length,
  };
}

import { z } from "zod";

/**
 * Schemes of work and lesson plans. A scheme is a term's plan, one row per lesson; a lesson plan is one
 * lesson written out. The wording of the fields follows the KICD / CBC layout, and the same fields are
 * used for 8-4-4 classes (topic and sub-topic go in the strand and sub-strand boxes).
 */
const text = (max: number) => z.string().trim().max(max).default("");

export const schemeRowSchema = z.object({
  week: z.number().int().min(1).max(20),
  lesson: z.number().int().min(1).max(10),
  strand: text(300),
  subStrand: text(300),
  outcomes: text(1500),
  inquiry: text(600),
  experiences: text(1500),
  resources: text(600),
  assessment: text(600),
  remarks: text(600),
});
export type SchemeRow = z.infer<typeof schemeRowSchema>;

export const MAX_SCHEME_ROWS = 120;
export const schemeRowsSchema = z.array(schemeRowSchema).max(MAX_SCHEME_ROWS);

export const lessonContentSchema = z.object({
  strand: text(300),
  subStrand: text(300),
  outcomes: text(1500),
  inquiry: text(600),
  competencies: text(600),
  values: text(600),
  resources: text(1000),
  introduction: text(3000),
  development: text(3000),
  conclusion: text(3000),
  assessment: text(1500),
  reflection: text(3000),
});
export type LessonContent = z.infer<typeof lessonContentSchema>;

export const EMPTY_LESSON: LessonContent = lessonContentSchema.parse({});

/** Stored JSON is read defensively: a damaged value becomes an empty one rather than an error page. */
export function parseRows(json: unknown): SchemeRow[] {
  const r = schemeRowsSchema.safeParse(json);
  return r.success ? sortRows(r.data) : [];
}

export function parseContent(json: unknown): LessonContent {
  const r = lessonContentSchema.safeParse(json);
  return r.success ? r.data : EMPTY_LESSON;
}

export function sortRows(rows: SchemeRow[]): SchemeRow[] {
  return [...rows].sort((a, b) => a.week - b.week || a.lesson - b.lesson);
}

/** A lesson plan written from one line of the scheme. The title is the sub-strand, else the strand. */
export function lessonFromSchemeRow(row: SchemeRow): { topic: string; content: LessonContent } {
  const topic = (row.subStrand || row.strand || `Week ${row.week}, lesson ${row.lesson}`).slice(0, 200);
  return {
    topic,
    content: {
      ...EMPTY_LESSON,
      strand: row.strand,
      subStrand: row.subStrand,
      outcomes: row.outcomes,
      inquiry: row.inquiry,
      resources: row.resources,
      development: row.experiences,
      assessment: row.assessment,
    },
  };
}

export interface Pair {
  subjectId: string;
  classLevelId: string;
}

/** A teacher may plan only for the subject and class pairs they are assigned to. */
export function pairAllowed(pairs: readonly Pair[] | null, subjectId: string, classLevelId: string): boolean {
  if (pairs === null) return true;
  return pairs.some((p) => p.subjectId === subjectId && p.classLevelId === classLevelId);
}

/** Distinct subject and class-level pairs from a teacher's assignments. */
export function pairsFromAssignments(rows: { subjectId: string; stream: { classLevelId: string } }[]): Pair[] {
  const seen = new Set<string>();
  const out: Pair[] = [];
  for (const r of rows) {
    const key = `${r.subjectId}|${r.stream.classLevelId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ subjectId: r.subjectId, classLevelId: r.stream.classLevelId });
  }
  return out;
}

/** Which of the requested scheme rows exist, in order, without repeats. */
export function pickRows(rows: SchemeRow[], indexes: number[]): SchemeRow[] {
  const out: SchemeRow[] = [];
  for (const i of [...new Set(indexes)]) if (Number.isInteger(i) && i >= 0 && i < rows.length) out.push(rows[i]);
  return out;
}

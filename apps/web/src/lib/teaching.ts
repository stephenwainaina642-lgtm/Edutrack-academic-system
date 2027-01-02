import type { LessonContent, SchemeRow, TeachingOptions } from "./types";

/** The headings used on screen and in the printout. CBC classes use the KICD wording, 8-4-4 classes the older one. */
export interface Labels {
  strand: string;
  subStrand: string;
  outcomes: string;
  inquiry: string;
  experiences: string;
  competencies: string;
  values: string;
}

export const CBC_LABELS: Labels = {
  strand: "Strand",
  subStrand: "Sub-strand",
  outcomes: "Specific learning outcomes",
  inquiry: "Key inquiry questions",
  experiences: "Learning experiences",
  competencies: "Core competencies",
  values: "Values",
};

export const KCSE_LABELS: Labels = {
  strand: "Topic",
  subStrand: "Sub-topic",
  outcomes: "Objectives",
  inquiry: "Key questions",
  experiences: "Teaching and learning activities",
  competencies: "Skills",
  values: "Values",
};

export function labelsForPhase(phase: string | null | undefined): Labels {
  return phase === "SECONDARY_844" ? KCSE_LABELS : CBC_LABELS;
}

export const emptyRow = (week = 1, lesson = 1): SchemeRow => ({
  week, lesson, strand: "", subStrand: "", outcomes: "", inquiry: "", experiences: "", resources: "", assessment: "", remarks: "",
});

export const emptyContent = (): LessonContent => ({
  strand: "", subStrand: "", outcomes: "", inquiry: "", competencies: "", values: "", resources: "",
  introduction: "", development: "", conclusion: "", assessment: "", reflection: "",
});

/** The next line to add: the next lesson in the same week, or lesson 1 of the next week after ten. */
export function nextRow(rows: SchemeRow[]): SchemeRow {
  const last = rows[rows.length - 1];
  if (!last) return emptyRow(1, 1);
  if (last.lesson >= 10) return emptyRow(Math.min(20, last.week + 1), 1);
  return emptyRow(last.week, last.lesson + 1);
}

/** Learning areas a teacher may plan for; everyone else sees them all. */
export function subjectChoices(o: TeachingOptions) {
  if (o.pairs === null) return o.subjects;
  const ids = new Set(o.pairs.map((p) => p.subjectId));
  return o.subjects.filter((s) => ids.has(s.id));
}

/** Classes allowed for a chosen learning area. */
export function levelChoices(o: TeachingOptions, subjectId: string) {
  if (o.pairs === null) return o.classLevels;
  const ids = new Set(o.pairs.filter((p) => p.subjectId === subjectId).map((p) => p.classLevelId));
  return o.classLevels.filter((l) => ids.has(l.id));
}

export const authorName = (a: { firstName: string; lastName: string }) => `${a.firstName} ${a.lastName}`.trim();

/** "2027-01-12" -> "12 January 2027", for the printout. */
export function prettyDate(d: string | null | undefined): string {
  if (!d) return "";
  const [y, m, day] = d.split("-").map(Number);
  if (!y || !m || !day) return "";
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

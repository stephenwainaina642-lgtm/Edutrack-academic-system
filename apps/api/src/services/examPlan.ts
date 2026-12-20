export interface PlannedSubject {
  subjectId: string;
  maxMarks: number;
  weight: number;
  components?: { name: string; max: number; weight: number }[];
}

export interface LevelOffer {
  id: string;
  name: string;
  /** Learning areas the class offers. Empty means the class has no restriction. */
  offered: Set<string>;
}

export interface ExamPlan {
  classLevelId: string | null;
  levelName: string | null;
  subjects: PlannedSubject[];
  /** Chosen learning areas this class does not offer, left out of its exam. */
  dropped: string[];
}

/**
 * Works out the exams to create: one school-wide exam when no class is chosen, otherwise one exam per
 * class with the chosen learning areas that class actually offers. Maximum marks and papers are the
 * same in every class; a class that needs different ones gets a separate exam.
 */
export function planExams(levels: LevelOffer[], subjects: PlannedSubject[]): { plans: ExamPlan[]; problems: string[] } {
  if (levels.length === 0) return { plans: [{ classLevelId: null, levelName: null, subjects, dropped: [] }], problems: [] };
  const plans: ExamPlan[] = [];
  const problems: string[] = [];
  for (const level of levels) {
    const unrestricted = level.offered.size === 0;
    const kept = subjects.filter((s) => unrestricted || level.offered.has(s.subjectId));
    const dropped = subjects.filter((s) => !kept.includes(s)).map((s) => s.subjectId);
    if (kept.length === 0) {
      problems.push(`${level.name} does not offer any of the chosen learning areas`);
      continue;
    }
    plans.push({ classLevelId: level.id, levelName: level.name, subjects: kept, dropped });
  }
  return { plans, problems };
}

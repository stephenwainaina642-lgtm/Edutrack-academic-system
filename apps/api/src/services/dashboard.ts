import { prisma } from "../lib/prisma.js";
import { genderGroup } from "./analysis.js";
import { distribution, percentDone, rankByMean, rollup, weightedMean, type GroupStat } from "./dashboardStats.js";
import { computeExamResults, type ResultScope } from "./results.js";

export interface Performance {
  title: string;
  learners: number;
  mean: number | null;
  passRate: number | null;
  passMark: number;
  supportThreshold: number;
  needSupport: number;
  byClass: GroupStat[];
  byGender: GroupStat[];
  subjects: GroupStat[];
  distribution: { grade: string; count: number }[];
  trend: { label: string; mean: number | null; learners: number }[];
}

interface Options {
  passMark: number;
  supportThreshold: number;
  /** Only these subjects are shown (a head of department's, or the ones a teacher teaches). */
  subjectCodes?: Set<string> | null;
}

const examLabel = (e: { name: string; classLevel?: { name: string } | null }) => (e.classLevel ? `${e.name} – ${e.classLevel.name}` : e.name);

/**
 * How the latest published results look: overall, by class, by gender, by subject and by grade,
 * plus the trend over the last few published exams. Exams with the same name in the same term
 * (one per class) are treated as one sitting. Null when nothing has been published yet.
 */
export async function performanceSnapshot(schoolId: string, scope: ResultScope, opts: Options): Promise<Performance | null> {
  const exams = await prisma.exam.findMany({
    where: { schoolId, status: { in: ["PUBLISHED", "CLOSED"] } },
    orderBy: [{ term: { startDate: "desc" } }, { createdAt: "desc" }],
    take: 40,
    include: { term: { include: { academicYear: true } } },
  });
  if (exams.length === 0) return null;

  // Group the exams into sittings, newest first.
  const groups: { key: string; name: string; term: string; year: string; ids: string[] }[] = [];
  for (const e of exams) {
    const key = `${e.termId}|${e.name}`;
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, name: e.name, term: e.term.name, year: e.term.academicYear.name, ids: [] };
      groups.push(g);
    }
    g.ids.push(e.id);
  }
  const recent = groups.slice(0, 6);

  const computed = new Map<string, NonNullable<Awaited<ReturnType<typeof computeExamResults>>>>();
  for (const g of recent) {
    for (const id of g.ids.slice(0, 12)) {
      const r = await computeExamResults(schoolId, id, scope, opts.passMark);
      if (r) computed.set(id, r);
    }
  }

  const trend = [...recent].reverse().map((g) => {
    const parts = g.ids.flatMap((id) => {
      const r = computed.get(id);
      return r ? [{ mean: r.summary.mean, n: r.summary.count }] : [];
    });
    return { label: `${g.name} · ${g.term} ${g.year}`, mean: weightedMean(parts), learners: parts.reduce((a, p) => a + p.n, 0) };
  });

  const latest = recent[0];
  const latestResults = latest.ids.flatMap((id) => {
    const r = computed.get(id);
    return r ? r.results : [];
  });
  const withMark = latestResults.filter((r) => r.meanPercent !== null);
  const firstExam = computed.get(latest.ids[0]);

  const subjectRows = latestResults.flatMap((r) =>
    r.subjects.filter((c) => !opts.subjectCodes || opts.subjectCodes.has(c.code)).map((c) => ({ key: c.subject, percent: c.percent })),
  );

  return {
    title: `${latest.name} · ${latest.term} ${latest.year}`,
    learners: withMark.length,
    mean: weightedMean(rollup(withMark.map((r) => ({ key: "all", percent: r.meanPercent })), opts.passMark).map((g) => ({ mean: g.mean, n: g.learners }))),
    passRate: rollup(withMark.map((r) => ({ key: "all", percent: r.meanPercent })), opts.passMark)[0]?.passRate ?? null,
    passMark: opts.passMark,
    supportThreshold: opts.supportThreshold,
    needSupport: withMark.filter((r) => (r.meanPercent as number) < opts.supportThreshold).length,
    byClass: rankByMean(rollup(latestResults.map((r) => ({ key: r.stream, percent: r.meanPercent })), opts.passMark)),
    byGender: rollup(latestResults.map((r) => ({ key: genderGroup(r.gender), percent: r.meanPercent })), opts.passMark).filter((g) => g.learners > 0),
    subjects: rankByMean(rollup(subjectRows, opts.passMark)),
    distribution: distribution(
      latestResults.map((r) => r.meanGrade),
      firstExam ? firstExam.exam.scale.map((s) => s.grade) : [],
    ),
    trend,
  };
}

export interface MarkingProgress {
  examId: string;
  exam: string;
  status: string;
  total: number;
  done: number;
  percent: number | null;
  behind: { subject: string; missing: number }[];
}

/** For each exam still open for marks: how much has been entered and which subjects are furthest behind. */
export async function markingProgress(schoolId: string, subjectIds?: string[] | null): Promise<MarkingProgress[]> {
  const exams = await prisma.exam.findMany({
    where: { schoolId, status: { in: ["OPEN", "MARKING"] } },
    orderBy: { createdAt: "desc" },
    take: 12,
    include: { classLevel: { select: { name: true } }, subjects: { include: { subject: true } } },
  });
  const out: MarkingProgress[] = [];
  for (const e of exams) {
    const subjects = e.subjects.filter((es) => !subjectIds || subjectIds.includes(es.subjectId));
    if (subjects.length === 0) continue;
    const rows = await prisma.mark.groupBy({
      by: ["examSubjectId", "status"],
      where: { examSubjectId: { in: subjects.map((s) => s.id) } },
      _count: true,
    });
    let total = 0;
    let missingAll = 0;
    const behind: { subject: string; missing: number }[] = [];
    for (const es of subjects) {
      const mine = rows.filter((r) => r.examSubjectId === es.id);
      const all = mine.reduce((a, r) => a + r._count, 0);
      const missing = mine.filter((r) => r.status === "MISSING").reduce((a, r) => a + r._count, 0);
      total += all;
      missingAll += missing;
      if (missing > 0) behind.push({ subject: es.subject.name, missing });
    }
    behind.sort((a, b) => b.missing - a.missing);
    out.push({
      examId: e.id,
      exam: examLabel(e),
      status: e.status,
      total,
      done: total - missingAll,
      percent: percentDone(total - missingAll, total),
      behind: behind.slice(0, 4),
    });
  }
  return out;
}

export interface TodoItem {
  examId: string;
  exam: string;
  subject: string;
  subjectId: string;
  streamId: string;
  stream: string;
  missing: number;
  total: number;
}

/** What a teacher still has to enter: each open exam for each class and subject they are assigned. */
export async function teacherTodo(schoolId: string, userId: string): Promise<TodoItem[]> {
  const assignments = await prisma.teacherAssignment.findMany({
    where: { teacherId: userId },
    include: { subject: true, stream: { include: { classLevel: true } } },
  });
  if (assignments.length === 0) return [];
  const exams = await prisma.exam.findMany({
    where: { schoolId, status: { in: ["OPEN", "MARKING"] } },
    include: { classLevel: { select: { name: true } }, subjects: true },
  });
  const items: TodoItem[] = [];
  for (const a of assignments) {
    for (const e of exams) {
      if (e.classLevelId && e.classLevelId !== a.stream.classLevelId) continue;
      const es = e.subjects.find((s) => s.subjectId === a.subjectId);
      if (!es) continue;
      const rows = await prisma.mark.groupBy({
        by: ["status"],
        where: { examSubjectId: es.id, student: { streamId: a.streamId, active: true } },
        _count: true,
      });
      const total = rows.reduce((n, r) => n + r._count, 0);
      if (total === 0) continue;
      const missing = rows.filter((r) => r.status === "MISSING").reduce((n, r) => n + r._count, 0);
      items.push({
        examId: e.id,
        exam: examLabel(e),
        subject: a.subject.name,
        subjectId: a.subjectId,
        streamId: a.streamId,
        stream: `${a.stream.classLevel.name} ${a.stream.name}`,
        missing,
        total,
      });
    }
  }
  return items.sort((x, y) => y.missing - x.missing);
}

export interface Registry {
  total: number;
  byClass: { label: string; learners: number; girls: number; boys: number }[];
  gaps: { guardianPhone: number; upi: number; dateOfBirth: number; gender: number };
  recent: { name: string; admissionNumber: string; stream: string }[];
}

/** Learner counts by class and gender, and how many records are missing details a school usually needs. */
export async function registrySummary(schoolId: string): Promise<Registry> {
  const students = await prisma.student.findMany({
    where: { schoolId, active: true },
    orderBy: { createdAt: "desc" },
    select: {
      firstName: true,
      lastName: true,
      admissionNumber: true,
      gender: true,
      guardianPhone: true,
      upi: true,
      dateOfBirth: true,
      stream: { select: { name: true, classLevel: { select: { name: true, order: true } } } },
    },
  });
  const classes = new Map<string, { label: string; order: number; learners: number; girls: number; boys: number }>();
  for (const s of students) {
    const label = `${s.stream.classLevel.name} ${s.stream.name}`;
    const c = classes.get(label) ?? { label, order: s.stream.classLevel.order, learners: 0, girls: 0, boys: 0 };
    c.learners++;
    const g = genderGroup(s.gender);
    if (g === "Female") c.girls++;
    if (g === "Male") c.boys++;
    classes.set(label, c);
  }
  return {
    total: students.length,
    byClass: [...classes.values()].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label)).map(({ order: _o, ...rest }) => rest),
    gaps: {
      guardianPhone: students.filter((s) => !s.guardianPhone).length,
      upi: students.filter((s) => !s.upi).length,
      dateOfBirth: students.filter((s) => !s.dateOfBirth).length,
      gender: students.filter((s) => genderGroup(s.gender) === "Not stated").length,
    },
    recent: students.slice(0, 5).map((s) => ({ name: `${s.firstName} ${s.lastName}`, admissionNumber: s.admissionNumber, stream: `${s.stream.classLevel.name} ${s.stream.name}` })),
  };
}

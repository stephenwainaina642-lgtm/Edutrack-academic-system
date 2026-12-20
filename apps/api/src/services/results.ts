import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { enrolKey, enrolledSet } from "./enrolment.js";
import {
  bestSeven,
  gradeFor,
  gradeFromMeanPoints,
  kcseRankValue,
  rank,
  scoreStudentExam,
  roundValue,
  subjectResult,
  summarise,
  usesBestSeven,
  weightedAverage,
  weightedMeanPercent,
  type Boundary,
  type MarkInput,
} from "./grading.js";

export interface ResultScope {
  streamId?: string;
  /** Every stream of one class level, e.g. all of Grade 7. */
  classLevelId?: string;
  /** Set for teachers: they only see learners in streams they teach. null = no restriction. */
  allowedStreamIds?: string[] | null;
}

/** Streams in which a teacher has at least one subject assignment. */
export async function teacherStreamIds(userId: string): Promise<string[]> {
  const [rows, classes] = await Promise.all([
    prisma.teacherAssignment.findMany({
      where: { teacherId: userId },
      select: { streamId: true },
      distinct: ["streamId"],
    }),
    // A class teacher sees the whole class even without teaching a subject in it.
    prisma.stream.findMany({ where: { classTeacherId: userId }, select: { id: true } }),
  ]);
  return [...new Set([...rows.map((r) => r.streamId), ...classes.map((c) => c.id)])];
}

/** An exam set for a class level fixes the level; school-wide exams keep whatever the caller asked for. */
export function withExamLevel(scope: ResultScope, exam: { classLevelId: string | null }): ResultScope {
  return exam.classLevelId ? { ...scope, classLevelId: exam.classLevelId } : scope;
}

/** Prisma filter for students, applying the requested stream and any teacher restriction. */
export function studentScope(scope: ResultScope): {
  streamId?: string | { in: string[] };
  stream?: { classLevelId: string };
} {
  const { streamId, classLevelId, allowedStreamIds } = scope;
  const level = classLevelId ? { stream: { classLevelId } } : {};
  if (allowedStreamIds) {
    if (streamId) return { ...level, streamId: allowedStreamIds.includes(streamId) ? streamId : "__none__" };
    return { ...level, streamId: { in: allowedStreamIds } };
  }
  return streamId ? { ...level, streamId } : level;
}

export interface SubjectCell {
  subject: string;
  code: string;
  status: string;
  score: number | null;
  maxMarks: number;
  percent: number | null;
  grade: string | null;
  points: number | null;
  descriptor: string | null;
  rank: number | null;
  /** True when this subject counts towards the mean (always for most scales; best seven for KCSE). */
  counted?: boolean;
}

export interface StudentResult {
  studentId: string;
  admissionNumber: string;
  name: string;
  gender: string | null;
  stream: string;
  subjects: SubjectCell[];
  meanPercent: number | null;
  meanGrade: string | null;
  meanDescriptor: string | null;
  /** Points of the overall level (8 for EE1 on the eight-level scale). */
  meanPoints: number | null;
  totalPoints: number;
  /** KCSE only: how many subjects counted and whether all seven places were filled. */
  bestSeven?: { count: number; complete: boolean } | null;
  rank: number | null;
}

/** What a report card prints from the learner's term record: attendance and the two remarks. */
export interface CardRecord {
  daysOpen: number | null;
  daysPresent: number | null;
  classTeacherComment: string;
  headTeacherComment: string;
}

/** Term records for the learners on a set of report cards, keyed by learner id. Learners without one are left out. */
export async function termRecordsFor(schoolId: string, termId: string, studentIds: string[]): Promise<Record<string, CardRecord>> {
  if (studentIds.length === 0) return {};
  const rows = await prisma.learnerTermRecord.findMany({ where: { schoolId, termId, studentId: { in: studentIds } } });
  const out: Record<string, CardRecord> = {};
  for (const r of rows) {
    out[r.studentId] = {
      daysOpen: r.daysOpen,
      daysPresent: r.daysPresent,
      classTeacherComment: r.classTeacherComment ?? "",
      headTeacherComment: r.headTeacherComment ?? "",
    };
  }
  return out;
}

export async function computeExamResults(schoolId: string, examId: string, scope: ResultScope, passMark = 50) {
  const exam = await prisma.exam.findFirst({
    where: { id: examId, schoolId },
    include: {
      term: { include: { academicYear: true } },
      gradeScale: { include: { boundaries: true } },
      subjects: { include: { subject: true }, orderBy: { subject: { code: "asc" } } },
    },
  });
  if (!exam) return null;

  const scale = exam.gradeScale;
  const boundaries: Boundary[] = scale.boundaries;
  // An exam set for one class level only ever covers the learners of that level.
  const students = await prisma.student.findMany({
    where: { schoolId, active: true, ...studentScope(withExamLevel(scope, exam)) },
    include: {
      stream: { include: { classLevel: true } },
      marks: { where: { examSubject: { examId: exam.id } } },
    },
    orderBy: { lastName: "asc" },
  });

  const enrolled = await enrolledSet(
    students.map((s) => s.id),
    exam.subjects.map((es) => es.subjectId),
  );

  const kcse = usesBestSeven(scale);
  // What each learner is ranked on: mean points under the KCSE rule, mean percent otherwise.
  const rankValue = new Map<string, number | null>();

  const rows: StudentResult[] = students.map((st) => {
    const inputs: MarkInput[] = [];
    const cells: SubjectCell[] = [];
    for (const es of exam.subjects) {
      const m = st.marks.find((x) => x.examSubjectId === es.id);
      // A learner who does not take an elective is exempt from it, not missing it.
      const takes = es.subject.compulsory || enrolled.has(enrolKey(st.id, es.subjectId));
      const input: MarkInput = {
        score: m?.score ?? null,
        status: m?.status ?? (takes ? "MISSING" : "EXEMPT"),
        maxMarks: es.maxMarks,
        weight: es.weight,
      };
      inputs.push(input);
      const r = subjectResult(input, boundaries, scale.decimals, scale.rounding);
      cells.push({
        subject: es.subject.name,
        code: es.subject.code,
        status: input.status,
        score: input.score,
        maxMarks: es.maxMarks,
        percent: r.percent,
        grade: r.grade,
        points: r.points,
        descriptor: r.descriptor,
        rank: null,
      });
    }
    const meanRaw = weightedMeanPercent(inputs);
    const mean = meanRaw === null ? null : roundValue(meanRaw, scale.decimals, scale.rounding);

    if (kcse) {
      const bs = bestSeven(cells.map((c, i) => ({ group: exam.subjects[i].subject.group, points: c.points, percent: c.percent })));
      const chosen = new Set(bs.selected);
      cells.forEach((c, i) => (c.counted = chosen.has(i)));
      const gradeBoundary = bs.meanPoints === null ? null : gradeFromMeanPoints(bs.meanPoints, boundaries);
      rankValue.set(st.id, kcseRankValue(bs.meanPoints, mean));
      return {
        studentId: st.id,
        admissionNumber: st.admissionNumber,
        name: `${st.firstName} ${st.lastName}`,
        gender: st.gender,
        stream: `${st.stream.classLevel.name} ${st.stream.name}`,
        subjects: cells,
        meanPercent: mean,
        meanGrade: gradeBoundary?.grade ?? null,
        meanDescriptor: gradeBoundary?.descriptor ?? null,
        meanPoints: bs.meanPoints === null ? null : Math.round(bs.meanPoints * 100) / 100,
        totalPoints: bs.totalPoints,
        bestSeven: { count: bs.count, complete: bs.complete },
        rank: null,
      };
    }

    cells.forEach((c) => (c.counted = c.points !== null));
    const meanBoundary = mean === null ? null : gradeFor(mean, boundaries);
    rankValue.set(st.id, mean);
    return {
      studentId: st.id,
      admissionNumber: st.admissionNumber,
      name: `${st.firstName} ${st.lastName}`,
      gender: st.gender,
      stream: `${st.stream.classLevel.name} ${st.stream.name}`,
      subjects: cells,
      meanPercent: mean,
      meanGrade: meanBoundary?.grade ?? null,
      meanDescriptor: meanBoundary?.descriptor ?? null,
      meanPoints: meanBoundary?.points ?? null,
      totalPoints: cells.reduce((a, c) => a + (c.points ?? 0), 0),
      bestSeven: null,
      rank: null,
    };
  });

  // Overall and per-subject positions, following the scale's ranking policy.
  const overall = rank(
    rows.map((r) => ({ id: r.studentId, value: rankValue.get(r.studentId) ?? null })),
    scale.rankingPolicy,
  );
  rows.forEach((r) => (r.rank = overall.get(r.studentId) ?? null));

  exam.subjects.forEach((es, idx) => {
    const ranks = rank(
      rows.map((r) => ({ id: r.studentId, value: r.subjects[idx].percent })),
      scale.rankingPolicy,
    );
    rows.forEach((r) => (r.subjects[idx].rank = ranks.get(r.studentId) ?? null));
  });

  const results = [...rows].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name));

  return {
    exam: {
      id: exam.id,
      name: exam.name,
      status: exam.status,
      termId: exam.termId,
      term: exam.term.name,
      year: exam.term.academicYear.name,
      curriculum: scale.curriculum,
      rankingPolicy: scale.rankingPolicy,
      scaleName: scale.name,
      meanRule: kcse ? ("BEST_SEVEN" as const) : ("ALL" as const),
      // The best-seven rule needs subject groups. With none marked compulsory the groups were never set.
      groupsMissing: kcse && !exam.subjects.some((es) => es.subject.group === "COMPULSORY"),
      scale: [...boundaries]
        .sort((a, b) => b.minPercent - a.minPercent)
        .map((b, i, all) => ({
          grade: b.grade,
          minPercent: b.minPercent,
          maxPercent: i === 0 ? 100 : all[i - 1].minPercent - 1,
          points: b.points ?? null,
          descriptor: b.descriptor ?? null,
        })),
    },
    subjects: exam.subjects.map((es) => ({
      examSubjectId: es.id,
      subject: es.subject.name,
      code: es.subject.code,
      group: es.subject.group,
      maxMarks: es.maxMarks,
    })),
    summary: summarise(
      rows.map((r) => r.meanPercent),
      passMark,
    ),
    results,
  };
}

export async function computeSubjectAnalysis(schoolId: string, examId: string, scope: ResultScope, passMark = 50) {
  const exam = await prisma.exam.findFirst({
    where: { id: examId, schoolId },
    include: {
      gradeScale: { include: { boundaries: true } },
      subjects: { include: { subject: true }, orderBy: { subject: { code: "asc" } } },
    },
  });
  if (!exam) return null;
  const scale = exam.gradeScale;

  const marks = await prisma.mark.findMany({
    where: {
      examSubject: { examId: exam.id },
      student: { schoolId, active: true, ...studentScope(withExamLevel(scope, exam)) },
    },
  });

  const subjects = exam.subjects.map((es) => {
    const own = marks.filter((m) => m.examSubjectId === es.id);
    const results = own.map((m) =>
      subjectResult(
        { score: m.score, status: m.status, maxMarks: es.maxMarks },
        scale.boundaries,
        scale.decimals,
        scale.rounding,
      ),
    );
    const distribution: Record<string, number> = {};
    results.forEach((r) => {
      if (r.grade) distribution[r.grade] = (distribution[r.grade] ?? 0) + 1;
    });
    return {
      subject: es.subject.name,
      code: es.subject.code,
      ...summarise(
        results.map((r) => r.percent),
        passMark,
      ),
      distribution,
      absent: own.filter((m) => m.status === "ABSENT").length,
      exempt: own.filter((m) => m.status === "EXEMPT").length,
      missing: own.filter((m) => m.status === "MISSING").length,
    };
  });

  return {
    exam: { id: exam.id, name: exam.name },
    gradeOrder: [...scale.boundaries].sort((a, b) => b.minPercent - a.minPercent).map((b) => b.grade),
    subjects,
  };
}

/**
 * A learner's academic record: every published or closed exam, oldest first.
 * Draft and in-progress exams are left out so a record only ever shows final results.
 */
export async function computeStudentRecord(schoolId: string, studentId: string) {
  const student = await prisma.student.findFirst({
    where: { id: studentId, schoolId },
    include: { stream: { include: { classLevel: true } }, school: { select: { name: true } } },
  });
  if (!student) return null;

  const marks = await prisma.mark.findMany({
    where: { studentId, examSubject: { exam: { schoolId, status: { in: ["PUBLISHED", "CLOSED"] } } } },
    include: {
      examSubject: {
        include: {
          subject: true,
          exam: {
            include: {
              term: { include: { academicYear: true } },
              gradeScale: { include: { boundaries: true } },
            },
          },
        },
      },
    },
  });

  const byExam = new Map<string, typeof marks>();
  for (const m of marks) {
    const list = byExam.get(m.examSubject.examId) ?? [];
    list.push(m);
    byExam.set(m.examSubject.examId, list);
  }

  const exams = [...byExam.values()]
    .map((list) => {
      const exam = list[0].examSubject.exam;
      const scale = exam.gradeScale;
      const scored = scoreStudentExam(
        list
          .map((m) => ({
            subject: m.examSubject.subject.name,
            code: m.examSubject.subject.code,
            group: m.examSubject.subject.group,
            score: m.score,
            status: m.status,
            maxMarks: m.examSubject.maxMarks,
            weight: m.examSubject.weight,
          }))
          .sort((a, b) => a.code.localeCompare(b.code)),
        { boundaries: scale.boundaries, decimals: scale.decimals, rounding: scale.rounding, bestSeven: usesBestSeven(scale) },
      );
      return {
        sortKey: [exam.term.academicYear.startDate.getTime(), exam.term.startDate.getTime(), exam.createdAt.getTime()],
        examId: exam.id,
        name: exam.name,
        term: exam.term.name,
        year: exam.term.academicYear.name,
        curriculum: scale.curriculum,
        subjects: scored.subjects.map((s) => ({
          subject: s.subject,
          code: s.code,
          status: s.status,
          score: s.score,
          maxMarks: s.maxMarks,
          percent: s.percent,
          grade: s.grade,
          points: s.points,
          descriptor: s.descriptor,
          counted: s.counted,
        })),
        meanPercent: scored.meanPercent,
        meanGrade: scored.meanGrade,
        meanDescriptor: scored.meanDescriptor,
        meanPoints: scored.meanPoints,
        totalPoints: scored.totalPoints,
        bestSeven: scored.bestSeven,
      };
    })
    .sort((a, b) => a.sortKey[0] - b.sortKey[0] || a.sortKey[1] - b.sortKey[1] || a.sortKey[2] - b.sortKey[2])
    .map(({ sortKey, ...rest }) => {
      void sortKey;
      return rest;
    });

  return {
    school: { name: student.school.name },
    student: {
      id: student.id,
      admissionNumber: student.admissionNumber,
      name: `${student.firstName} ${student.lastName}`,
      gender: student.gender,
      stream: `${student.stream.classLevel.name} ${student.stream.name}`,
      streamId: student.streamId,
    },
    exams,
  };
}


export interface TermSubjectCell {
  subject: string;
  code: string;
  percent: number | null;
  grade: string | null;
  points: number | null;
  descriptor: string | null;
  rank: number | null;
  /** The learner's percent in each chosen exam, in the same order as `exams`. null = no mark counted. */
  byExam: (number | null)[];
  /** True when this subject counts towards the term mean (best seven for KCSE). */
  counted?: boolean;
}

export type TermResult =
  | { ok: false; code: number; message: string }
  | { ok: true; data: Awaited<ReturnType<typeof buildTermData>> };

/**
 * Combines several published exams of one term into a term result.
 * Each subject's term percent is the weighted average of its percents in the exams where
 * the learner has a mark; the term mean is the weighted average of the exam means.
 * Grades, rounding and ranking follow the grade scale of the latest chosen exam.
 */
export async function computeTermResults(
  schoolId: string,
  items: { examId: string; weight: number }[],
  scope: ResultScope,
  passMark = 50,
): Promise<TermResult> {
  const ids = items.map((i) => i.examId);
  if (new Set(ids).size !== ids.length) return { ok: false, code: 400, message: "Each exam can be chosen once" };
  if (items.some((i) => !(i.weight > 0))) return { ok: false, code: 400, message: "Weights must be greater than zero" };

  const exams = await prisma.exam.findMany({
    where: { schoolId, id: { in: ids } },
    include: { term: { include: { academicYear: true } }, gradeScale: { include: { boundaries: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (exams.length !== ids.length) return { ok: false, code: 404, message: "Exam not found" };
  if (exams.some((e) => e.status !== "PUBLISHED" && e.status !== "CLOSED")) {
    return { ok: false, code: 409, message: "Term reports use published exams only" };
  }
  if (new Set(exams.map((e) => e.termId)).size !== 1) {
    return { ok: false, code: 400, message: "Choose exams from the same term" };
  }
  if (new Set(exams.map((e) => e.classLevelId ?? "")).size !== 1) {
    return { ok: false, code: 400, message: "Choose exams that were set for the same class" };
  }
  if (new Set(exams.map((e) => e.gradeScale.curriculum)).size !== 1) {
    return { ok: false, code: 400, message: "Exams must use the same curriculum" };
  }

  const perExam = await Promise.all(exams.map((e) => computeExamResults(schoolId, e.id, scope, passMark)));
  if (perExam.some((r) => r === null)) return { ok: false, code: 404, message: "Exam not found" };

  const weightOf = new Map(items.map((i) => [i.examId, i.weight]));
  const scale = exams[exams.length - 1].gradeScale;
  return {
    ok: true,
    data: buildTermData(
      exams.map((e, i) => ({ exam: e, weight: weightOf.get(e.id)!, data: perExam[i]! })),
      scale,
      passMark,
    ),
  };
}

type ExamWithScale = Prisma.ExamGetPayload<{
  include: { term: { include: { academicYear: true } }; gradeScale: { include: { boundaries: true } } };
}>;

function buildTermData(
  parts: { exam: ExamWithScale; weight: number; data: NonNullable<Awaited<ReturnType<typeof computeExamResults>>> }[],
  scale: ExamWithScale["gradeScale"],
  passMark: number,
) {
  const totalWeight = parts.reduce((a, p) => a + p.weight, 0);
  const boundaries: Boundary[] = scale.boundaries;

  // Subjects across all chosen exams, keyed by code.
  const subjects = new Map<string, string>();
  for (const p of parts) for (const s of p.data.subjects) if (!subjects.has(s.code)) subjects.set(s.code, s.subject);
  const codes = [...subjects.keys()].sort();
  const groupOf = new Map<string, string>();
  for (const p of parts) for (const s of p.data.subjects) if (!groupOf.has(s.code)) groupOf.set(s.code, s.group);
  const kcse = usesBestSeven(scale);
  const rankValue = new Map<string, number | null>();

  // Learners across all chosen exams (a learner may be missing from an exam's list only if inactive then).
  const learners = new Map<string, StudentResult>();
  for (const p of parts) for (const r of p.data.results) if (!learners.has(r.studentId)) learners.set(r.studentId, r);

  const rows = [...learners.values()].map((base) => {
    const examResults = parts.map((p) => p.data.results.find((r) => r.studentId === base.studentId) ?? null);
    const cells: TermSubjectCell[] = codes.map((code) => {
      const byExam = examResults.map((er) => er?.subjects.find((c) => c.code === code)?.percent ?? null);
      const raw = weightedAverage(byExam.map((value, i) => ({ value, weight: parts[i].weight })));
      const percent = raw === null ? null : roundValue(raw, scale.decimals, scale.rounding);
      const b = percent === null ? null : gradeFor(percent, boundaries);
      return {
        subject: subjects.get(code)!,
        code,
        percent,
        grade: b?.grade ?? null,
        points: b?.points ?? null,
        descriptor: b?.descriptor ?? null,
        rank: null,
        byExam,
      };
    });
    const meanRaw = weightedAverage(examResults.map((er, i) => ({ value: er?.meanPercent ?? null, weight: parts[i].weight })));
    const meanPercent = meanRaw === null ? null : roundValue(meanRaw, scale.decimals, scale.rounding);
    const examMeans = examResults.map((er) => er?.meanPercent ?? null);

    if (kcse) {
      // The term grade follows the same rule as a single exam: best seven subjects, in points.
      const bs = bestSeven(cells.map((c) => ({ group: groupOf.get(c.code) ?? "OTHER", points: c.points, percent: c.percent })));
      const chosen = new Set(bs.selected);
      cells.forEach((c, i) => (c.counted = chosen.has(i)));
      const gb = bs.meanPoints === null ? null : gradeFromMeanPoints(bs.meanPoints, boundaries);
      rankValue.set(base.studentId, kcseRankValue(bs.meanPoints, meanPercent));
      return {
        studentId: base.studentId,
        admissionNumber: base.admissionNumber,
        name: base.name,
        stream: base.stream,
        subjects: cells,
        examMeans,
        meanPercent,
        meanGrade: gb?.grade ?? null,
        meanDescriptor: gb?.descriptor ?? null,
        meanPoints: bs.meanPoints === null ? null : Math.round(bs.meanPoints * 100) / 100,
        totalPoints: bs.totalPoints,
        bestSeven: { count: bs.count, complete: bs.complete } as { count: number; complete: boolean } | null,
        rank: null as number | null,
      };
    }

    const mb = meanPercent === null ? null : gradeFor(meanPercent, boundaries);
    cells.forEach((c) => (c.counted = c.points !== null));
    rankValue.set(base.studentId, meanPercent);
    return {
      studentId: base.studentId,
      admissionNumber: base.admissionNumber,
      name: base.name,
      stream: base.stream,
      subjects: cells,
      examMeans,
      meanPercent,
      meanGrade: mb?.grade ?? null,
      meanDescriptor: mb?.descriptor ?? null,
      meanPoints: (mb?.points ?? null) as number | null,
      totalPoints: cells.reduce((a, c) => a + (c.points ?? 0), 0),
      bestSeven: null as { count: number; complete: boolean } | null,
      rank: null as number | null,
    };
  });

  const overall = rank(rows.map((r) => ({ id: r.studentId, value: rankValue.get(r.studentId) ?? null })), scale.rankingPolicy);
  rows.forEach((r) => (r.rank = overall.get(r.studentId) ?? null));
  codes.forEach((_, idx) => {
    const ranks = rank(rows.map((r) => ({ id: r.studentId, value: r.subjects[idx].percent })), scale.rankingPolicy);
    rows.forEach((r) => (r.subjects[idx].rank = ranks.get(r.studentId) ?? null));
  });
  const results = rows.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name));

  const first = parts[0].exam;
  return {
    term: { name: first.term.name, year: first.term.academicYear.name },
    termId: first.termId,
    curriculum: scale.curriculum,
    rankingPolicy: scale.rankingPolicy,
    scaleName: scale.name,
    meanRule: kcse ? ("BEST_SEVEN" as const) : ("ALL" as const),
    groupsMissing: kcse && parts.some((p) => p.data.exam.groupsMissing),
    exams: parts.map((p) => ({
      id: p.exam.id,
      name: p.exam.name,
      weight: p.weight,
      sharePercent: Math.round((p.weight / totalWeight) * 1000) / 10,
    })),
    subjects: codes.map((code) => ({ code, subject: subjects.get(code)! })),
    summary: summarise(results.map((r) => r.meanPercent), passMark),
    results,
  };
}

import { prisma } from "../lib/prisma.js";
import {
  gradeFor,
  rank,
  roundValue,
  subjectResult,
  summarise,
  weightedMeanPercent,
  type Boundary,
  type MarkInput,
} from "./grading.js";

export interface ResultScope {
  streamId?: string;
  /** Set for teachers: they only see learners in streams they teach. null = no restriction. */
  allowedStreamIds?: string[] | null;
}

/** Streams in which a teacher has at least one subject assignment. */
export async function teacherStreamIds(userId: string): Promise<string[]> {
  const rows = await prisma.teacherAssignment.findMany({
    where: { teacherId: userId },
    select: { streamId: true },
    distinct: ["streamId"],
  });
  return rows.map((r) => r.streamId);
}

/** Prisma filter for students, applying the requested stream and any teacher restriction. */
export function studentScope(scope: ResultScope): { streamId?: string | { in: string[] } } {
  const { streamId, allowedStreamIds } = scope;
  if (allowedStreamIds) {
    if (streamId) return { streamId: allowedStreamIds.includes(streamId) ? streamId : "__none__" };
    return { streamId: { in: allowedStreamIds } };
  }
  return streamId ? { streamId } : {};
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
}

export interface StudentResult {
  studentId: string;
  admissionNumber: string;
  name: string;
  stream: string;
  subjects: SubjectCell[];
  meanPercent: number | null;
  meanGrade: string | null;
  meanDescriptor: string | null;
  totalPoints: number;
  rank: number | null;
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
  const students = await prisma.student.findMany({
    where: { schoolId, active: true, ...studentScope(scope) },
    include: {
      stream: { include: { classLevel: true } },
      marks: { where: { examSubject: { examId: exam.id } } },
    },
    orderBy: { lastName: "asc" },
  });

  const rows: StudentResult[] = students.map((st) => {
    const inputs: MarkInput[] = [];
    const cells: SubjectCell[] = [];
    for (const es of exam.subjects) {
      const m = st.marks.find((x) => x.examSubjectId === es.id);
      const input: MarkInput = {
        score: m?.score ?? null,
        status: m?.status ?? "MISSING",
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
    const meanBoundary = mean === null ? null : gradeFor(mean, boundaries);
    return {
      studentId: st.id,
      admissionNumber: st.admissionNumber,
      name: `${st.firstName} ${st.lastName}`,
      stream: `${st.stream.classLevel.name} ${st.stream.name}`,
      subjects: cells,
      meanPercent: mean,
      meanGrade: meanBoundary?.grade ?? null,
      meanDescriptor: meanBoundary?.descriptor ?? null,
      totalPoints: cells.reduce((a, c) => a + (c.points ?? 0), 0),
      rank: null,
    };
  });

  // Overall and per-subject positions, following the scale's ranking policy.
  const overall = rank(
    rows.map((r) => ({ id: r.studentId, value: r.meanPercent })),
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
      term: exam.term.name,
      year: exam.term.academicYear.name,
      curriculum: scale.curriculum,
      rankingPolicy: scale.rankingPolicy,
      scaleName: scale.name,
    },
    subjects: exam.subjects.map((es) => ({
      examSubjectId: es.id,
      subject: es.subject.name,
      code: es.subject.code,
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
      student: { schoolId, active: true, ...studentScope(scope) },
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

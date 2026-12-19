import { Router, type Request } from "express";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../middleware/error.js";
import { schoolOf } from "../middleware/auth.js";
import { computeExamResults, studentScope, teacherStreamIds, type ResultScope } from "../services/results.js";

export const analyticsRouter = Router();

async function scopeFor(req: Request): Promise<ResultScope> {
  const streamId = typeof req.query.streamId === "string" && req.query.streamId ? req.query.streamId : undefined;
  const allowedStreamIds = req.user!.role === "TEACHER" ? await teacherStreamIds(req.user!.id) : null;
  return { streamId, allowedStreamIds };
}

function numberParam(v: unknown, fallback: number, min: number, max: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

/**
 * Average score per exam (and per subject) over time. Uses only counted marks, so
 * absent, exempt and missing entries never pull an average down.
 */
analyticsRouter.get(
  "/trends",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const scope = await scopeFor(req);

    const exams = await prisma.exam.findMany({
      where: { schoolId, status: { in: ["MARKING", "VALIDATED", "PUBLISHED", "CLOSED"] } },
      orderBy: { createdAt: "asc" },
      include: { term: { include: { academicYear: true } }, subjects: { include: { subject: true } } },
    });
    if (exams.length === 0) return res.json({ exams: [], subjects: [] });

    const marks = await prisma.mark.findMany({
      where: {
        status: "PRESENT",
        examSubject: { examId: { in: exams.map((e) => e.id) } },
        student: { schoolId, active: true, ...studentScope(scope) },
      },
      select: { score: true, examSubjectId: true },
    });

    const esMeta = new Map(
      exams.flatMap((e) => e.subjects.map((es) => [es.id, { examId: e.id, subject: es.subject.name, max: es.maxMarks }] as const)),
    );
    const examTotals = new Map<string, { sum: number; n: number }>();
    const subjectTotals = new Map<string, Map<string, { sum: number; n: number }>>(); // subject -> examId -> totals

    for (const m of marks) {
      const meta = esMeta.get(m.examSubjectId);
      if (!meta || m.score === null || meta.max <= 0) continue;
      const pct = (m.score / meta.max) * 100;
      const et = examTotals.get(meta.examId) ?? { sum: 0, n: 0 };
      et.sum += pct;
      et.n += 1;
      examTotals.set(meta.examId, et);

      const perExam = subjectTotals.get(meta.subject) ?? new Map<string, { sum: number; n: number }>();
      const st = perExam.get(meta.examId) ?? { sum: 0, n: 0 };
      st.sum += pct;
      st.n += 1;
      perExam.set(meta.examId, st);
      subjectTotals.set(meta.subject, perExam);
    }

    const round1 = (n: number) => Math.round(n * 10) / 10;
    res.json({
      exams: exams.map((e) => {
        const t = examTotals.get(e.id);
        return {
          id: e.id,
          name: e.name,
          term: e.term.name,
          year: e.term.academicYear.name,
          meanPercent: t && t.n > 0 ? round1(t.sum / t.n) : null,
          marksCounted: t?.n ?? 0,
        };
      }),
      subjects: [...subjectTotals.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([subject, perExam]) => ({
          subject,
          means: exams.map((e) => {
            const t = perExam.get(e.id);
            return t && t.n > 0 ? round1(t.sum / t.n) : null;
          }),
        })),
    });
  }),
);

/**
 * Learners who may need extra support in an exam: low overall mean, a clear drop since the
 * previous exam, or several weak subjects. This is a prompt for a teacher's judgement,
 * not a verdict.
 */
analyticsRouter.get(
  "/support",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const examId = typeof req.query.examId === "string" ? req.query.examId : "";
    if (!examId) return res.status(400).json({ error: "examId is required" });
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { supportThreshold: true } });
    const threshold = numberParam(req.query.threshold, school?.supportThreshold ?? 40, 1, 100);
    const declineBy = numberParam(req.query.declineBy, 10, 1, 100);
    const scope = await scopeFor(req);

    const current = await computeExamResults(schoolId, examId, scope);
    if (!current) return res.status(404).json({ error: "Exam not found" });

    const thisExam = await prisma.exam.findFirst({ where: { id: examId, schoolId } });
    const previous = thisExam
      ? await prisma.exam.findFirst({
          where: { schoolId, createdAt: { lt: thisExam.createdAt }, status: { in: ["MARKING", "VALIDATED", "PUBLISHED", "CLOSED"] } },
          orderBy: { createdAt: "desc" },
        })
      : null;
    const prevResults = previous ? await computeExamResults(schoolId, previous.id, scope) : null;
    const prevMean = new Map((prevResults?.results ?? []).map((r) => [r.studentId, r.meanPercent]));

    const learners = current.results
      .filter((r) => r.meanPercent !== null)
      .map((r) => {
        const before = prevMean.get(r.studentId) ?? null;
        const change = before !== null && r.meanPercent !== null ? Math.round((r.meanPercent - before) * 10) / 10 : null;
        const weakSubjects = r.subjects
          .filter((s) => s.percent !== null && s.percent < threshold)
          .map((s) => ({ subject: s.subject, percent: s.percent as number }));
        const reasons: string[] = [];
        if ((r.meanPercent as number) < threshold) reasons.push("LOW_MEAN");
        if (change !== null && change <= -declineBy) reasons.push("DECLINING");
        if (weakSubjects.length >= 2) reasons.push("WEAK_SUBJECTS");
        return {
          studentId: r.studentId,
          admissionNumber: r.admissionNumber,
          name: r.name,
          stream: r.stream,
          meanPercent: r.meanPercent,
          previousMean: before,
          change,
          weakSubjects,
          reasons,
        };
      })
      .filter((l) => l.reasons.length > 0)
      .sort((a, b) => (a.meanPercent as number) - (b.meanPercent as number));

    res.json({
      exam: current.exam,
      previousExam: previous ? { id: previous.id, name: previous.name } : null,
      threshold,
      declineBy,
      learners,
    });
  }),
);

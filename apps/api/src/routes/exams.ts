import { Router, type Request } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { enrolKey, enrolledSet } from "../services/enrolment.js";
import {
  computeExamResults,
  computeSubjectAnalysis,
  computeTermResults,
  termRecordsFor,
  teacherStreamIds,
  type ResultScope,
} from "../services/results.js";
import { planExams } from "../services/examPlan.js";
import { ACADEMIC_OFFICE, RESULT_VIEWERS } from "../services/permissions.js";

export const examsRouter = Router();

/** Builds the learner scope for this request: requested stream plus teacher restriction. */
async function scopeFor(req: Request): Promise<ResultScope> {
  const streamId = typeof req.query.streamId === "string" && req.query.streamId ? req.query.streamId : undefined;
  const allowedStreamIds = req.user!.role === "TEACHER" ? await teacherStreamIds(req.user!.id) : null;
  return { streamId, allowedStreamIds };
}

/** An explicit ?passMark wins; otherwise the school's own pass mark (default 50). */
async function passMarkOf(req: Request, schoolId: string): Promise<number> {
  const n = Number(req.query.passMark);
  if (Number.isFinite(n) && n > 0 && n <= 100) return n;
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { passMark: true } });
  return school?.passMark ?? 50;
}

examsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const exams = await prisma.exam.findMany({
      where: { schoolId },
      orderBy: { createdAt: "desc" },
      include: {
        term: { include: { academicYear: true } },
        gradeScale: { select: { id: true, name: true, curriculum: true, rankingPolicy: true } },
        classLevel: { select: { id: true, name: true } },
        subjects: { include: { subject: true }, orderBy: { subject: { code: "asc" } } },
      },
    });
    res.json({ exams });
  }),
);

const createSchema = z.object({
  name: z.string().min(1),
  termId: z.string().min(1),
  gradeScaleId: z.string().min(1),
  startsOn: z.coerce.date().optional(),
  endsOn: z.coerce.date().optional(),
  /**
   * The classes this exam is set for. One exam is made per class, all with the same subjects and
   * maximum marks. Leave empty for a school-wide exam. A class with different subjects or maximums
   * gets its own exam.
   */
  classLevelIds: z.array(z.string().min(1)).max(20).default([]),
  subjects: z
    .array(
      z.object({
        subjectId: z.string().min(1),
        maxMarks: z.number().positive().default(100),
        weight: z.number().positive().default(1),
        components: z
          .array(z.object({ name: z.string(), max: z.number().positive(), weight: z.number().positive() }))
          .optional(),
      }),
    )
    .min(1),
});

examsRouter.post(
  "/",
  requireRole(...ACADEMIC_OFFICE),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = createSchema.parse(req.body);
    for (const s of data.subjects) {
      const names = (s.components ?? []).map((c) => c.name.trim());
      if (new Set(names).size !== names.length || names.some((n) => !n)) {
        return res.status(400).json({ error: "Paper and CAT names must be unique and not blank" });
      }
    }
    const [term, scale] = await Promise.all([
      prisma.term.findFirst({ where: { id: data.termId, academicYear: { schoolId } } }),
      prisma.gradeScale.findFirst({ where: { id: data.gradeScaleId, schoolId } }),
    ]);
    if (!term || !scale) return res.status(400).json({ error: "Term or grade scale not found" });

    // Every subject must belong to this school, and appear only once.
    const subjectIds = data.subjects.map((s) => s.subjectId);
    if (new Set(subjectIds).size !== subjectIds.length) {
      return res.status(400).json({ error: "A subject can only be added to an exam once" });
    }
    const ownSubjects = await prisma.subject.count({ where: { schoolId, id: { in: subjectIds } } });
    if (ownSubjects !== subjectIds.length) return res.status(400).json({ error: "One or more subjects were not found in this school" });

    // One exam per chosen class (or a single school-wide exam when none is chosen).
    const levelRows = data.classLevelIds.length
      ? await prisma.classLevel.findMany({
          where: { schoolId, id: { in: [...new Set(data.classLevelIds)] } },
          include: { offered: { select: { subjectId: true } } },
          orderBy: { order: "asc" },
        })
      : [];
    if (levelRows.length !== new Set(data.classLevelIds).size) return res.status(400).json({ error: "One of the classes was not found" });
    const { plans, problems } = planExams(
      levelRows.map((l) => ({ id: l.id, name: l.name, offered: new Set(l.offered.map((x) => x.subjectId)) })),
      data.subjects.map((s) => ({ subjectId: s.subjectId, maxMarks: s.maxMarks, weight: s.weight, components: s.components })),
    );
    if (problems.length > 0) return res.status(400).json({ error: problems.join(". ") });

    const exams = await prisma.$transaction(
      plans.map((plan) =>
        prisma.exam.create({
          data: {
            schoolId,
            name: data.name,
            termId: data.termId,
            gradeScaleId: data.gradeScaleId,
            classLevelId: plan.classLevelId,
            startsOn: data.startsOn,
            endsOn: data.endsOn,
            subjects: {
              create: plan.subjects.map((s) => ({
                subjectId: s.subjectId,
                maxMarks: s.maxMarks,
                weight: s.weight,
                components: s.components ?? undefined,
              })),
            },
          },
          include: { subjects: true },
        }),
      ),
    );
    for (const exam of exams) {
      await audit({ schoolId, userId: req.user!.id, action: "exam.create", entity: "Exam", entityId: exam.id });
    }
    const subjectName = new Map((await prisma.subject.findMany({ where: { schoolId, id: { in: subjectIds } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const notes = plans
      .filter((p) => p.dropped.length > 0)
      .map((p) => ({ level: p.levelName, left_out: p.dropped.map((id) => subjectName.get(id) ?? id) }));
    res.status(201).json({ exam: exams[0], exams, notes });
  }),
);

const statusSchema = z.object({
  status: z.enum(["DRAFT", "OPEN", "MARKING", "VALIDATED", "PUBLISHED", "CLOSED"]),
});

// Each status may move forward one step or back one step.
const ORDER = ["DRAFT", "OPEN", "MARKING", "VALIDATED", "PUBLISHED", "CLOSED"] as const;

examsRouter.patch(
  "/:examId/status",
  requireRole(...ACADEMIC_OFFICE),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { status } = statusSchema.parse(req.body);
    const exam = await prisma.exam.findFirst({
      where: { id: req.params.examId, schoolId },
      include: { subjects: { include: { subject: true } } },
    });
    if (!exam) return res.status(404).json({ error: "Exam not found" });

    const step = ORDER.indexOf(status) - ORDER.indexOf(exam.status);
    if (Math.abs(step) !== 1) {
      return res.status(409).json({ error: `An exam cannot move from ${exam.status} to ${status} directly` });
    }

    if (status === "VALIDATED") {
      const missing = await prisma.mark.count({
        where: { examSubject: { examId: exam.id }, status: "MISSING" },
      });
      if (missing > 0) {
        return res.status(409).json({ error: `${missing} marks are still missing`, missing });
      }
    }

    // Opening an exam creates a MISSING entry for every learner who takes each subject
    // (everyone for compulsory subjects, enrolled learners for electives) so submission
    // progress is visible from the start.
    if (status === "OPEN" && exam.status === "DRAFT") {
      const students = await prisma.student.findMany({
        where: { schoolId, active: true, ...(exam.classLevelId ? { stream: { classLevelId: exam.classLevelId } } : {}) },
        select: { id: true },
      });
      const enrolled = await enrolledSet(
        students.map((s) => s.id),
        exam.subjects.map((es) => es.subjectId),
      );
      await prisma.mark.createMany({
        data: exam.subjects.flatMap((es) =>
          students
            .filter((st) => es.subject.compulsory || enrolled.has(enrolKey(st.id, es.subjectId)))
            .map((st) => ({ examSubjectId: es.id, studentId: st.id, status: "MISSING" as const })),
        ),
        skipDuplicates: true,
      });
    }

    const updated = await prisma.exam.update({ where: { id: exam.id }, data: { status } });
    await audit({
      schoolId,
      userId: req.user!.id,
      action: "exam.status",
      entity: "Exam",
      entityId: exam.id,
      metadata: { from: exam.status, to: status },
    });
    res.json({ exam: updated });
  }),
);

/** Submission progress per subject: how many learners are present, absent, exempt or missing. */
examsRouter.get(
  "/:examId/progress",
  requireRole(...RESULT_VIEWERS),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const exam = await prisma.exam.findFirst({
      where: { id: req.params.examId, schoolId },
      include: { subjects: { include: { subject: true }, orderBy: { subject: { code: "asc" } } } },
    });
    if (!exam) return res.status(404).json({ error: "Exam not found" });

    const rows = await prisma.mark.groupBy({
      by: ["examSubjectId", "status"],
      where: { examSubject: { examId: exam.id } },
      _count: true,
    });
    const progress = exam.subjects.map((es) => {
      const counts: Record<string, number> = { PRESENT: 0, ABSENT: 0, EXEMPT: 0, MISSING: 0 };
      rows.filter((r) => r.examSubjectId === es.id).forEach((r) => (counts[r.status] = r._count));
      const total = counts.PRESENT + counts.ABSENT + counts.EXEMPT + counts.MISSING;
      return { subject: es.subject.name, examSubjectId: es.id, total, ...counts };
    });
    res.json({ progress });
  }),
);

const termReportSchema = z.object({
  examIds: z.string().min(1),
  weights: z.string().optional(),
});

/**
 * Term report: several published exams of one term combined by weight.
 * ?examIds=a,b,c&weights=30,30,40 (weights default to equal). Optional ?streamId and ?passMark.
 */
examsRouter.get(
  "/term-report",
  requireRole(...RESULT_VIEWERS),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const q = termReportSchema.parse(req.query);
    const ids = q.examIds.split(",").map((x) => x.trim()).filter(Boolean);
    if (ids.length < 1 || ids.length > 6) return res.status(400).json({ error: "Choose between 1 and 6 exams" });
    const weights = q.weights ? q.weights.split(",").map((x) => Number(x)) : ids.map(() => 1);
    if (weights.length !== ids.length || weights.some((w) => !Number.isFinite(w) || w <= 0)) {
      return res.status(400).json({ error: "Give one positive weight per exam" });
    }
    const [school, result] = await Promise.all([
      prisma.school.findUnique({ where: { id: schoolId }, select: { name: true, county: true } }),
      computeTermResults(schoolId, ids.map((examId, i) => ({ examId, weight: weights[i] })), await scopeFor(req), await passMarkOf(req, schoolId)),
    ]);
    if (!school) return res.status(404).json({ error: "School not found" });
    if (!result.ok) return res.status(result.code).json({ error: result.message });
    const records = await termRecordsFor(schoolId, result.data.termId, result.data.results.map((r) => r.studentId));
    res.json({ school, ...result.data, records });
  }),
);

/** Student results with grades, mean, points and ranks. Optional ?streamId and ?passMark. */
examsRouter.get(
  "/:examId/results",
  requireRole(...RESULT_VIEWERS),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = await computeExamResults(schoolId, req.params.examId, await scopeFor(req), await passMarkOf(req, schoolId));
    if (!data) return res.status(404).json({ error: "Exam not found" });
    res.json(data);
  }),
);

/** Per-subject analysis: mean, range, pass rate, grade distribution, absent/missing counts. */
examsRouter.get(
  "/:examId/analysis",
  requireRole(...RESULT_VIEWERS),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = await computeSubjectAnalysis(schoolId, req.params.examId, await scopeFor(req), await passMarkOf(req, schoolId));
    if (!data) return res.status(404).json({ error: "Exam not found" });
    res.json(data);
  }),
);

/** Everything needed to print report cards: school, exam, class means and each learner's results. */
examsRouter.get(
  "/:examId/report-cards",
  requireRole(...RESULT_VIEWERS),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const scope = await scopeFor(req);
    const [school, results, analysis] = await Promise.all([
      prisma.school.findUnique({ where: { id: schoolId }, select: { name: true, county: true } }),
      computeExamResults(schoolId, req.params.examId, scope),
      computeSubjectAnalysis(schoolId, req.params.examId, scope),
    ]);
    if (!results || !analysis || !school) return res.status(404).json({ error: "Exam not found" });
    if (results.exam.status === "DRAFT" || results.exam.status === "OPEN") {
      return res.status(409).json({ error: "Report cards are available once marking has started" });
    }
    const records = await termRecordsFor(schoolId, results.exam.termId, results.results.map((r) => r.studentId));
    res.json({ school, ...results, classMeans: analysis.subjects, records });
  }),
);

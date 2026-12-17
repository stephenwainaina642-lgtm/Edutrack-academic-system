import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import {
  rank,
  roundValue,
  subjectResult,
  summarise,
  weightedMeanPercent,
  type Boundary,
  type MarkInput,
} from "../services/grading.js";

export const examsRouter = Router();

examsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const exams = await prisma.exam.findMany({
      where: { schoolId },
      orderBy: { createdAt: "desc" },
      include: { term: { include: { academicYear: true } }, subjects: { include: { subject: true } } },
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
  requireRole("SCHOOL_ADMIN", "PRINCIPAL", "EXAM_OFFICER"),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = createSchema.parse(req.body);
    const [term, scale] = await Promise.all([
      prisma.term.findFirst({ where: { id: data.termId, academicYear: { schoolId } } }),
      prisma.gradeScale.findFirst({ where: { id: data.gradeScaleId, schoolId } }),
    ]);
    if (!term || !scale) return res.status(400).json({ error: "Term or grade scale not found" });

    const exam = await prisma.exam.create({
      data: {
        schoolId,
        name: data.name,
        termId: data.termId,
        gradeScaleId: data.gradeScaleId,
        startsOn: data.startsOn,
        endsOn: data.endsOn,
        subjects: {
          create: data.subjects.map((s) => ({
            subjectId: s.subjectId,
            maxMarks: s.maxMarks,
            weight: s.weight,
            components: s.components ?? undefined,
          })),
        },
      },
      include: { subjects: true },
    });
    await audit({ schoolId, userId: req.user!.id, action: "exam.create", entity: "Exam", entityId: exam.id });
    res.status(201).json({ exam });
  }),
);

const statusSchema = z.object({
  status: z.enum(["DRAFT", "OPEN", "MARKING", "VALIDATED", "PUBLISHED", "CLOSED"]),
});

examsRouter.patch(
  "/:examId/status",
  requireRole("SCHOOL_ADMIN", "PRINCIPAL", "EXAM_OFFICER"),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { status } = statusSchema.parse(req.body);
    const exam = await prisma.exam.findFirst({ where: { id: req.params.examId, schoolId } });
    if (!exam) return res.status(404).json({ error: "Exam not found" });

    if (status === "VALIDATED") {
      const missing = await prisma.mark.count({
        where: { examSubject: { examId: exam.id }, status: "MISSING" },
      });
      if (missing > 0) {
        return res.status(409).json({ error: `${missing} marks are still missing`, missing });
      }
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

/** Submission progress per subject: how many learners still have missing marks. */
examsRouter.get(
  "/:examId/progress",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const exam = await prisma.exam.findFirst({
      where: { id: req.params.examId, schoolId },
      include: { subjects: { include: { subject: true } } },
    });
    if (!exam) return res.status(404).json({ error: "Exam not found" });

    const rows = await prisma.mark.groupBy({
      by: ["examSubjectId", "status"],
      where: { examSubject: { examId: exam.id } },
      _count: true,
    });
    const progress = exam.subjects.map((es) => {
      const counts = { PRESENT: 0, ABSENT: 0, EXEMPT: 0, MISSING: 0 } as Record<string, number>;
      rows.filter((r) => r.examSubjectId === es.id).forEach((r) => (counts[r.status] = r._count));
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      return { subject: es.subject.name, examSubjectId: es.id, total, ...counts };
    });
    res.json({ progress });
  }),
);

/** Student results with grades, mean, points and rank. Optional ?streamId filter. */
examsRouter.get(
  "/:examId/results",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const streamId = typeof req.query.streamId === "string" ? req.query.streamId : undefined;

    const exam = await prisma.exam.findFirst({
      where: { id: req.params.examId, schoolId },
      include: {
        gradeScale: { include: { boundaries: true } },
        subjects: { include: { subject: true } },
      },
    });
    if (!exam) return res.status(404).json({ error: "Exam not found" });

    const scale = exam.gradeScale;
    const boundaries: Boundary[] = scale.boundaries;
    const students = await prisma.student.findMany({
      where: { schoolId, active: true, ...(streamId ? { streamId } : {}) },
      include: {
        stream: { include: { classLevel: true } },
        marks: { where: { examSubject: { examId: exam.id } } },
      },
      orderBy: { lastName: "asc" },
    });

    const esById = new Map(exam.subjects.map((es) => [es.id, es]));
    const rows = students.map((st) => {
      const inputs: MarkInput[] = [];
      const subjects = st.marks.flatMap((m) => {
        const es = esById.get(m.examSubjectId);
        if (!es) return [];
        const input: MarkInput = { score: m.score, status: m.status, maxMarks: es.maxMarks, weight: es.weight };
        inputs.push(input);
        const r = subjectResult(input, boundaries, scale.decimals, scale.rounding);
        return [{ subject: es.subject.name, code: es.subject.code, status: m.status, score: m.score, ...r }];
      });
      const meanRaw = weightedMeanPercent(inputs);
      const mean = meanRaw === null ? null : roundValue(meanRaw, scale.decimals, scale.rounding);
      const totalPoints = subjects.reduce((a, s) => a + (s.points ?? 0), 0);
      return {
        studentId: st.id,
        admissionNumber: st.admissionNumber,
        name: `${st.firstName} ${st.lastName}`,
        stream: `${st.stream.classLevel.name} ${st.stream.name}`,
        subjects,
        meanPercent: mean,
        totalPoints,
      };
    });

    const ranks = rank(
      rows.map((r) => ({ id: r.studentId, value: r.meanPercent })),
      scale.rankingPolicy,
    );
    const results = rows
      .map((r) => ({ ...r, rank: ranks.get(r.studentId) ?? null }))
      .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));

    res.json({
      exam: { id: exam.id, name: exam.name, curriculum: scale.curriculum, rankingPolicy: scale.rankingPolicy },
      summary: summarise(rows.map((r) => r.meanPercent)),
      results,
    });
  }),
);

/** Per-subject analysis: mean, range, pass rate, grade distribution. */
examsRouter.get(
  "/:examId/analysis",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const exam = await prisma.exam.findFirst({
      where: { id: req.params.examId, schoolId },
      include: {
        gradeScale: { include: { boundaries: true } },
        subjects: { include: { subject: true, marks: true } },
      },
    });
    if (!exam) return res.status(404).json({ error: "Exam not found" });
    const scale = exam.gradeScale;

    const subjects = exam.subjects.map((es) => {
      const results = es.marks.map((m) =>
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
        ...summarise(results.map((r) => r.percent)),
        distribution,
        absent: es.marks.filter((m) => m.status === "ABSENT").length,
        missing: es.marks.filter((m) => m.status === "MISSING").length,
      };
    });
    res.json({ exam: { id: exam.id, name: exam.name }, subjects });
  }),
);

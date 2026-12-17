import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { schoolOf } from "../middleware/auth.js";
import { validateMark } from "../services/grading.js";
import { studentScope } from "../services/results.js";

export const marksRouter = Router();

const WRITE_STATES = ["OPEN", "MARKING"];

/** Mark sheet for one subject in an exam: every learner with their current entry. */
marksRouter.get(
  "/:examSubjectId",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const es = await prisma.examSubject.findFirst({
      where: { id: req.params.examSubjectId, exam: { schoolId } },
      include: { subject: true, exam: true },
    });
    if (!es) return res.status(404).json({ error: "Exam subject not found" });

    const streamId = typeof req.query.streamId === "string" && req.query.streamId ? req.query.streamId : undefined;

    // Teachers only see the learners they teach this subject to.
    let allowedStreamIds: string[] | null = null;
    if (req.user!.role === "TEACHER") {
      const assignments = await prisma.teacherAssignment.findMany({
        where: { teacherId: req.user!.id, subjectId: es.subjectId },
        select: { streamId: true },
      });
      allowedStreamIds = assignments.map((a) => a.streamId);
    }
    const students = await prisma.student.findMany({
      where: { schoolId, active: true, ...studentScope({ streamId, allowedStreamIds }) },
      include: {
        stream: { include: { classLevel: true } },
        marks: { where: { examSubjectId: es.id } },
      },
      orderBy: { lastName: "asc" },
    });
    res.json({
      examSubject: { id: es.id, subject: es.subject.name, maxMarks: es.maxMarks, examStatus: es.exam.status },
      sheet: students.map((s) => ({
        studentId: s.id,
        admissionNumber: s.admissionNumber,
        name: `${s.firstName} ${s.lastName}`,
        stream: `${s.stream.classLevel.name} ${s.stream.name}`,
        score: s.marks[0]?.score ?? null,
        status: s.marks[0]?.status ?? "MISSING",
      })),
    });
  }),
);

const entrySchema = z.object({
  studentId: z.string().min(1),
  score: z.number().nullable().optional(),
  status: z.enum(["PRESENT", "ABSENT", "EXEMPT", "MISSING"]),
});
const bulkSchema = z.object({ entries: z.array(entrySchema).min(1).max(1000) });

/**
 * Bulk upsert (used by manual entry and Excel/CSV import after the client parses
 * the file). Valid rows are saved, invalid rows are returned with reasons so the
 * teacher can fix and resubmit them.
 */
marksRouter.put(
  "/:examSubjectId",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const user = req.user!;
    const { entries } = bulkSchema.parse(req.body);

    const es = await prisma.examSubject.findFirst({
      where: { id: req.params.examSubjectId, exam: { schoolId } },
      include: { exam: true },
    });
    if (!es) return res.status(404).json({ error: "Exam subject not found" });
    if (!WRITE_STATES.includes(es.exam.status)) {
      return res.status(409).json({ error: `Marks cannot be changed while the exam is ${es.exam.status}` });
    }

    const students = await prisma.student.findMany({
      where: { schoolId, id: { in: entries.map((e) => e.studentId) } },
      select: { id: true, streamId: true },
    });
    const streamOf = new Map(students.map((s) => [s.id, s.streamId]));

    // Teachers may only enter marks for the subject and streams assigned to them.
    let allowedStreams: Set<string> | null = null;
    if (user.role === "TEACHER") {
      const assignments = await prisma.teacherAssignment.findMany({
        where: { teacherId: user.id, subjectId: es.subjectId },
      });
      allowedStreams = new Set(assignments.map((a) => a.streamId));
    }

    const rejected: { studentId: string; error: string }[] = [];
    const accepted: z.infer<typeof entrySchema>[] = [];
    for (const e of entries) {
      const streamId = streamOf.get(e.studentId);
      if (!streamId) {
        rejected.push({ studentId: e.studentId, error: "Student not found in this school" });
        continue;
      }
      if (allowedStreams && !allowedStreams.has(streamId)) {
        rejected.push({ studentId: e.studentId, error: "You are not assigned to this class and subject" });
        continue;
      }
      const v = validateMark({ score: e.score, status: e.status, maxMarks: es.maxMarks });
      if (!v.ok) {
        rejected.push({ studentId: e.studentId, error: v.error! });
        continue;
      }
      accepted.push(e);
    }

    await prisma.$transaction(
      accepted.map((e) =>
        prisma.mark.upsert({
          where: { examSubjectId_studentId: { examSubjectId: es.id, studentId: e.studentId } },
          create: {
            examSubjectId: es.id,
            studentId: e.studentId,
            score: e.status === "PRESENT" ? (e.score ?? null) : null,
            status: e.status,
            enteredById: user.id,
          },
          update: {
            score: e.status === "PRESENT" ? (e.score ?? null) : null,
            status: e.status,
            enteredById: user.id,
          },
        }),
      ),
    );

    await audit({
      schoolId,
      userId: user.id,
      action: "marks.bulk_upsert",
      entity: "ExamSubject",
      entityId: es.id,
      metadata: { saved: accepted.length, rejected: rejected.length },
    });
    res.json({ saved: accepted.length, rejected });
  }),
);

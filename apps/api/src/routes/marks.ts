import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { MARK_ENTRY } from "../services/permissions.js";
import {
  combineComponents,
  levelScore,
  parseComponentDefs,
  representativePercent,
  validateMark,
  type ComponentEntry,
  type MarkStatus,
} from "../services/grading.js";
import { enrolKey, enrolledSet } from "../services/enrolment.js";
import { studentScope } from "../services/results.js";

export const marksRouter = Router();
// Everyone who may touch marks. Teachers are further limited to their own classes and subjects below.
marksRouter.use(requireRole(...MARK_ENTRY));

const WRITE_STATES = ["OPEN", "MARKING"];

function parseStoredComponents(raw: unknown): ComponentEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ComponentEntry[] = [];
  for (const c of raw) {
    if (c && typeof c === "object") {
      const { name, score, status } = c as Record<string, unknown>;
      if (typeof name === "string" && typeof status === "string") {
        out.push({ name, score: typeof score === "number" ? score : null, status: status as MarkStatus });
      }
    }
  }
  return out;
}

/** Mark sheet for one subject in an exam: every learner who takes it, with their current entry. */
marksRouter.get(
  "/:examSubjectId",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const es = await prisma.examSubject.findFirst({
      where: { id: req.params.examSubjectId, exam: { schoolId } },
      include: {
        subject: true,
        exam: { include: { gradeScale: { include: { boundaries: { orderBy: { minPercent: "desc" } } } } } },
      },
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

    // Electives: only learners enrolled in the subject (or who already have an entry) appear.
    const takesFilter = es.subject.compulsory
      ? {}
      : { OR: [{ subjects: { some: { subjectId: es.subjectId } } }, { marks: { some: { examSubjectId: es.id } } }] };

    const students = await prisma.student.findMany({
      where: {
        schoolId,
        active: true,
        ...studentScope({ streamId, allowedStreamIds, classLevelId: es.exam.classLevelId ?? undefined }),
        ...takesFilter,
      },
      include: {
        stream: { include: { classLevel: true } },
        marks: { where: { examSubjectId: es.id } },
      },
      orderBy: { lastName: "asc" },
    });
    res.json({
      examSubject: {
        id: es.id,
        subject: es.subject.name,
        maxMarks: es.maxMarks,
        examStatus: es.exam.status,
        elective: !es.subject.compulsory,
        components: parseComponentDefs(es.components),
        // Early years scales let teachers pick a level (EE, ME, AE, BE) instead of typing a mark.
        entryMode: es.exam.gradeScale.entryMode,
        levels: es.exam.gradeScale.boundaries.map((b) => ({
          grade: b.grade,
          minPercent: b.minPercent,
          descriptor: b.descriptor,
          representativePercent: representativePercent(es.exam.gradeScale.boundaries, b.grade),
        })),
      },
      sheet: students.map((s) => ({
        studentId: s.id,
        admissionNumber: s.admissionNumber,
        name: `${s.firstName} ${s.lastName}`,
        stream: `${s.stream.classLevel.name} ${s.stream.name}`,
        score: s.marks[0]?.score ?? null,
        status: s.marks[0]?.status ?? "MISSING",
        components: parseStoredComponents(s.marks[0]?.components),
      })),
    });
  }),
);

const statusEnum = z.enum(["PRESENT", "ABSENT", "EXEMPT", "MISSING"]);
const entrySchema = z.object({
  studentId: z.string().min(1),
  score: z.number().nullable().optional(),
  status: statusEnum,
  // A level on the exam's grade scale (EE, ME, ...). Stored as the middle of that level's band.
  level: z.string().trim().min(1).optional(),
  components: z
    .array(z.object({ name: z.string().min(1), score: z.number().nullable().optional(), status: statusEnum }))
    .optional(),
});
const bulkSchema = z.object({ entries: z.array(entrySchema).min(1).max(1000) });

interface Resolved {
  studentId: string;
  score: number | null;
  status: MarkStatus;
  components: ComponentEntry[] | null;
}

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
      include: { exam: { include: { gradeScale: { include: { boundaries: true } } } }, subject: true },
    });
    if (!es) return res.status(404).json({ error: "Exam subject not found" });
    if (!WRITE_STATES.includes(es.exam.status)) {
      return res.status(409).json({ error: `Marks cannot be changed while the exam is ${es.exam.status}` });
    }
    const defs = parseComponentDefs(es.components);

    const studentIds = entries.map((e) => e.studentId);
    const students = await prisma.student.findMany({
      where: { schoolId, id: { in: studentIds } },
      select: { id: true, streamId: true, stream: { select: { classLevelId: true } } },
    });
    const streamOf = new Map(students.map((s) => [s.id, s.streamId]));
    const levelOf = new Map(students.map((s) => [s.id, s.stream.classLevelId]));

    // Teachers may only enter marks for the subject and streams assigned to them.
    let allowedStreams: Set<string> | null = null;
    if (user.role === "TEACHER") {
      const assignments = await prisma.teacherAssignment.findMany({
        where: { teacherId: user.id, subjectId: es.subjectId },
      });
      allowedStreams = new Set(assignments.map((a) => a.streamId));
    }

    // Electives: only enrolled learners (or those who already have an entry) can be marked.
    let takers: Set<string> | null = null;
    if (!es.subject.compulsory) {
      const [enrolled, existing] = await Promise.all([
        enrolledSet(studentIds, [es.subjectId]),
        prisma.mark.findMany({ where: { examSubjectId: es.id, studentId: { in: studentIds } }, select: { studentId: true } }),
      ]);
      takers = new Set([...studentIds.filter((id) => enrolled.has(enrolKey(id, es.subjectId))), ...existing.map((m) => m.studentId)]);
    }

    const rejected: { studentId: string; error: string }[] = [];
    const accepted: Resolved[] = [];

    for (const e of entries) {
      const streamId = streamOf.get(e.studentId);
      if (!streamId) {
        rejected.push({ studentId: e.studentId, error: "Student not found in this school" });
        continue;
      }
      if (es.exam.classLevelId && levelOf.get(e.studentId) !== es.exam.classLevelId) {
        rejected.push({ studentId: e.studentId, error: "This learner is not in the class this exam was set for" });
        continue;
      }
      if (allowedStreams && !allowedStreams.has(streamId)) {
        rejected.push({ studentId: e.studentId, error: "You are not assigned to this class and subject" });
        continue;
      }
      if (takers && !takers.has(e.studentId)) {
        rejected.push({ studentId: e.studentId, error: "This learner does not take this subject" });
        continue;
      }

      if (e.level !== undefined && e.status === "PRESENT") {
        if (defs.length > 0) {
          rejected.push({ studentId: e.studentId, error: "Levels cannot be used for subjects with papers or CATs" });
          continue;
        }
        const score = levelScore(es.exam.gradeScale.boundaries, e.level, es.maxMarks);
        if (score === null) {
          rejected.push({ studentId: e.studentId, error: `"${e.level}" is not a level on ${es.exam.gradeScale.name}` });
          continue;
        }
        accepted.push({ studentId: e.studentId, status: "PRESENT", score, components: null });
        continue;
      }

      if (defs.length === 0) {
        const v = validateMark({ score: e.score, status: e.status, maxMarks: es.maxMarks });
        if (!v.ok) {
          rejected.push({ studentId: e.studentId, error: v.error! });
          continue;
        }
        accepted.push({
          studentId: e.studentId,
          status: e.status,
          score: e.status === "PRESENT" ? (e.score ?? null) : null,
          components: null,
        });
        continue;
      }

      // Subjects with papers/CATs: the subject mark is computed from the components.
      let comps: ComponentEntry[];
      if (e.components) {
        comps = e.components.map((c) => ({ name: c.name, score: c.score ?? null, status: c.status }));
      } else if (e.status === "ABSENT" || e.status === "EXEMPT") {
        comps = defs.map((d) => ({ name: d.name, score: null, status: e.status }));
      } else if (e.status === "MISSING") {
        comps = [];
      } else {
        rejected.push({ studentId: e.studentId, error: "Enter a score for each paper or CAT" });
        continue;
      }
      const combined = combineComponents(defs, comps, es.maxMarks);
      if (combined.error) {
        rejected.push({ studentId: e.studentId, error: combined.error });
        continue;
      }
      const stored = defs.map((d) => comps.find((c) => c.name === d.name) ?? { name: d.name, score: null, status: "MISSING" as MarkStatus });
      accepted.push({
        studentId: e.studentId,
        status: combined.status,
        score: combined.score,
        components: comps.length === 0 ? null : stored,
      });
    }

    await prisma.$transaction(
      accepted.map((e) =>
        prisma.mark.upsert({
          where: { examSubjectId_studentId: { examSubjectId: es.id, studentId: e.studentId } },
          create: {
            examSubjectId: es.id,
            studentId: e.studentId,
            score: e.score,
            status: e.status,
            components: e.components === null ? undefined : (e.components as unknown as Prisma.InputJsonValue),
            enteredById: user.id,
          },
          update: {
            score: e.score,
            status: e.status,
            // Prisma needs an explicit marker to store a database NULL in a JSON column.
            components: e.components === null ? Prisma.DbNull : (e.components as unknown as Prisma.InputJsonValue),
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
    res.json({
      saved: accepted.length,
      rejected,
      // Computed subject marks, so the screen can show the total for paper/CAT subjects.
      results: accepted.map((a) => ({ studentId: a.studentId, score: a.score, status: a.status })),
    });
  }),
);

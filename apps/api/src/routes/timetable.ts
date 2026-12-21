import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { ACADEMIC_OFFICE } from "../services/permissions.js";
import {
  DAY_NAMES,
  DEFAULT_PERIODS,
  generateTimetable,
  overlappingPeriods,
  periodProblem,
} from "../services/timetable.js";

export const timetableRouter = Router();

const manage = requireRole(...ACADEMIC_OFFICE);
const DAYS = [1, 2, 3, 4, 5];

const entryInclude = {
  subject: { select: { id: true, name: true, code: true } },
  teacher: { select: { id: true, firstName: true, lastName: true } },
  period: true,
  stream: { select: { id: true, name: true, classLevel: { select: { name: true } } } },
} as const;

/** The school day: lessons and breaks in order. Anyone signed in may read it. */
timetableRouter.get(
  "/periods",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const periods = await prisma.timetablePeriod.findMany({ where: { schoolId }, orderBy: { number: "asc" } });
    res.json({ periods, days: DAY_NAMES });
  }),
);

timetableRouter.post(
  "/periods/defaults",
  manage,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const existing = await prisma.timetablePeriod.count({ where: { schoolId } });
    if (existing > 0) return res.status(409).json({ error: "This school already has a school day set up." });
    await prisma.timetablePeriod.createMany({ data: DEFAULT_PERIODS.map((p) => ({ ...p, schoolId })) });
    await audit({ schoolId, userId: req.user!.id, action: "timetable.periods", entity: "School", entityId: schoolId });
    res.status(201).json({ created: DEFAULT_PERIODS.length });
  }),
);

const periodBody = z.object({
  name: z.string().trim().min(1).max(40),
  startTime: z.string(),
  endTime: z.string(),
  isBreak: z.boolean().default(false),
});

/** Add a period at the end of the day. */
timetableRouter.post(
  "/periods",
  manage,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const body = periodBody.parse(req.body);
    const problem = periodProblem(body);
    if (problem) return res.status(400).json({ error: problem });
    const existing = await prisma.timetablePeriod.findMany({ where: { schoolId }, orderBy: { number: "asc" } });
    const clash = overlappingPeriods([...existing, { name: body.name, startTime: body.startTime, endTime: body.endTime }]);
    if (clash) return res.status(400).json({ error: `${clash[0]} and ${clash[1]} overlap in time.` });
    const number = (existing[existing.length - 1]?.number ?? 0) + 1;
    const period = await prisma.timetablePeriod.create({ data: { ...body, schoolId, number } });
    res.status(201).json(period);
  }),
);

timetableRouter.patch(
  "/periods/:id",
  manage,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const body = periodBody.partial().parse(req.body);
    const current = await prisma.timetablePeriod.findFirst({ where: { id: req.params.id, schoolId } });
    if (!current) return res.status(404).json({ error: "Period not found" });
    const next = { ...current, ...body };
    const problem = periodProblem(next);
    if (problem) return res.status(400).json({ error: problem });
    const others = await prisma.timetablePeriod.findMany({ where: { schoolId, id: { not: current.id } } });
    const clash = overlappingPeriods([...others, next]);
    if (clash) return res.status(400).json({ error: `${clash[0]} and ${clash[1]} overlap in time.` });
    if (body.isBreak === true) {
      const used = await prisma.timetableEntry.count({ where: { periodId: current.id } });
      if (used > 0) return res.status(409).json({ error: "Lessons are already placed in this period, so it cannot become a break." });
    }
    const period = await prisma.timetablePeriod.update({ where: { id: current.id }, data: body });
    res.json(period);
  }),
);

timetableRouter.delete(
  "/periods/:id",
  manage,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const current = await prisma.timetablePeriod.findFirst({ where: { id: req.params.id, schoolId } });
    if (!current) return res.status(404).json({ error: "Period not found" });
    const used = await prisma.timetableEntry.count({ where: { periodId: current.id } });
    if (used > 0) return res.status(409).json({ error: "Lessons are placed in this period. Clear them first." });
    await prisma.timetablePeriod.delete({ where: { id: current.id } });
    res.json({ ok: true });
  }),
);

/** One class's week. */
timetableRouter.get(
  "/stream/:streamId",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const stream = await prisma.stream.findFirst({
      where: { id: req.params.streamId, classLevel: { schoolId } },
      select: { id: true, name: true, classLevel: { select: { name: true } } },
    });
    if (!stream) return res.status(404).json({ error: "Class not found" });
    const entries = await prisma.timetableEntry.findMany({
      where: { schoolId, streamId: stream.id },
      include: entryInclude,
    });
    res.json({ stream, entries });
  }),
);

/** One teacher's week. A teacher may only open their own. */
timetableRouter.get(
  "/teacher/:teacherId",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    if (req.user!.role === "TEACHER" && req.params.teacherId !== req.user!.id) {
      return res.status(403).json({ error: "You can only see your own timetable." });
    }
    const teacher = await prisma.user.findFirst({
      where: { id: req.params.teacherId, schoolId },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!teacher) return res.status(404).json({ error: "Teacher not found" });
    const entries = await prisma.timetableEntry.findMany({
      where: { schoolId, teacherId: teacher.id },
      include: entryInclude,
    });
    res.json({ teacher, entries });
  }),
);

/** Teachers who may take a subject in a class, for the grid's dropdown. */
timetableRouter.get(
  "/options",
  manage,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const streamId = z.string().parse(req.query.streamId);
    const assignments = await prisma.teacherAssignment.findMany({
      where: { streamId, stream: { classLevel: { schoolId } } },
      include: {
        subject: { select: { id: true, name: true, code: true } },
        teacher: { select: { id: true, firstName: true, lastName: true, active: true } },
      },
    });
    res.json({
      options: assignments
        .filter((a) => a.teacher.active)
        .map((a) => ({ subjectId: a.subjectId, subject: a.subject, teacherId: a.teacherId, teacher: a.teacher })),
    });
  }),
);

const entryBody = z.object({
  streamId: z.string(),
  periodId: z.string(),
  dayOfWeek: z.number().int().min(1).max(5),
  subjectId: z.string(),
  teacherId: z.string(),
  room: z.string().trim().max(40).optional(),
});

/** Place or replace one lesson, refusing anything that would put a class or teacher in two places. */
timetableRouter.put(
  "/entries",
  manage,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const b = entryBody.parse(req.body);
    const [stream, period, assignment] = await Promise.all([
      prisma.stream.findFirst({ where: { id: b.streamId, classLevel: { schoolId } }, select: { id: true } }),
      prisma.timetablePeriod.findFirst({ where: { id: b.periodId, schoolId } }),
      prisma.teacherAssignment.findFirst({
        where: { streamId: b.streamId, subjectId: b.subjectId, teacherId: b.teacherId, teacher: { schoolId } },
        include: { teacher: { select: { firstName: true, lastName: true } }, subject: { select: { name: true } } },
      }),
    ]);
    if (!stream) return res.status(404).json({ error: "Class not found" });
    if (!period) return res.status(404).json({ error: "Period not found" });
    if (period.isBreak) return res.status(400).json({ error: "Lessons cannot be placed in a break." });
    if (!assignment) {
      return res
        .status(400)
        .json({ error: "That teacher is not assigned to this subject in this class. Assign them under Classes and teachers first." });
    }
    const busy = await prisma.timetableEntry.findFirst({
      where: {
        schoolId,
        teacherId: b.teacherId,
        periodId: b.periodId,
        dayOfWeek: b.dayOfWeek,
        NOT: { streamId: b.streamId },
      },
      include: { stream: { select: { name: true, classLevel: { select: { name: true } } } } },
    });
    if (busy) {
      return res.status(409).json({
        error: `${assignment.teacher.firstName} ${assignment.teacher.lastName} is already teaching ${busy.stream.classLevel.name} ${busy.stream.name} at that time.`,
      });
    }
    const where = { streamId_periodId_dayOfWeek: { streamId: b.streamId, periodId: b.periodId, dayOfWeek: b.dayOfWeek } };
    const data = { subjectId: b.subjectId, teacherId: b.teacherId, room: b.room ?? null };
    const entry = await prisma.timetableEntry.upsert({
      where,
      update: data,
      create: { schoolId, streamId: b.streamId, periodId: b.periodId, dayOfWeek: b.dayOfWeek, ...data },
      include: entryInclude,
    });
    res.json(entry);
  }),
);

timetableRouter.delete(
  "/entries/:id",
  manage,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const removed = await prisma.timetableEntry.deleteMany({ where: { id: req.params.id, schoolId } });
    if (removed.count === 0) return res.status(404).json({ error: "Lesson not found" });
    res.json({ ok: true });
  }),
);

const generateBody = z.object({
  streamIds: z.array(z.string()).min(1).max(60),
  defaultLessons: z.number().int().min(0).max(12).default(4),
  /** Lessons per week for particular subjects; others use the default. */
  lessonsPerWeek: z.record(z.string(), z.number().int().min(0).max(12)).default({}),
  apply: z.boolean().default(false),
});

/**
 * Fill empty slots from the teaching assignments. Without apply it only shows what it would do.
 * Lessons already on the timetable are never moved, and a subject that is already in a class's week
 * only gets the lessons it is still missing.
 */
timetableRouter.post(
  "/generate",
  manage,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const b = generateBody.parse(req.body);

    const periods = await prisma.timetablePeriod.findMany({
      where: { schoolId, isBreak: false },
      orderBy: { number: "asc" },
    });
    if (periods.length === 0) return res.status(400).json({ error: "Set up the school day first." });

    const [assignments, existing] = await Promise.all([
      prisma.teacherAssignment.findMany({
        where: { streamId: { in: b.streamIds }, stream: { classLevel: { schoolId } }, teacher: { schoolId, active: true } },
        include: { subject: { select: { name: true } }, teacher: { select: { firstName: true, lastName: true } }, stream: { select: { name: true, classLevel: { select: { name: true } } } } },
      }),
      prisma.timetableEntry.findMany({ where: { schoolId } }),
    ]);

    const have = new Map<string, number>();
    for (const e of existing) {
      const k = `${e.streamId}|${e.subjectId}`;
      have.set(k, (have.get(k) ?? 0) + 1);
    }
    const requirements = assignments.map((a) => {
      const target = b.lessonsPerWeek[a.subjectId] ?? b.defaultLessons;
      const already = have.get(`${a.streamId}|${a.subjectId}`) ?? 0;
      return { streamId: a.streamId, subjectId: a.subjectId, teacherId: a.teacherId, lessons: Math.max(0, target - already) };
    });

    const result = generateTimetable({
      requirements,
      periodIds: periods.map((p) => p.id),
      days: DAYS,
      occupied: existing.map((e) => ({ streamId: e.streamId, periodId: e.periodId, day: e.dayOfWeek, teacherId: e.teacherId })),
    });

    const names = new Map(
      assignments.map((a) => [`${a.streamId}|${a.subjectId}`, { cls: `${a.stream.classLevel.name} ${a.stream.name}`, subject: a.subject.name, teacher: `${a.teacher.firstName} ${a.teacher.lastName}` }]),
    );
    const unplaced = result.unplaced.map((u) => ({ ...u, ...(names.get(`${u.streamId}|${u.subjectId}`) ?? {}) }));

    if (b.apply && result.placements.length > 0) {
      await prisma.timetableEntry.createMany({
        data: result.placements.map((p) => ({
          schoolId,
          streamId: p.streamId,
          periodId: p.periodId,
          dayOfWeek: p.day,
          subjectId: p.subjectId,
          teacherId: p.teacherId,
        })),
        skipDuplicates: true,
      });
      await audit({
        schoolId,
        userId: req.user!.id,
        action: "timetable.generate",
        entity: "School",
        entityId: schoolId,
        metadata: { placed: result.placements.length, unplaced: unplaced.length },
      });
    }
    res.json({ applied: b.apply, placed: result.placements.length, unplaced });
  }),
);

/** Remove every lesson for the chosen classes, so a timetable can be rebuilt. */
timetableRouter.post(
  "/clear",
  manage,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { streamIds } = z.object({ streamIds: z.array(z.string()).min(1).max(60) }).parse(req.body);
    const removed = await prisma.timetableEntry.deleteMany({ where: { schoolId, streamId: { in: streamIds } } });
    await audit({ schoolId, userId: req.user!.id, action: "timetable.clear", entity: "School", entityId: schoolId, metadata: { removed: removed.count } });
    res.json({ removed: removed.count });
  }),
);

import { Router, type Request } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { LEADERSHIP, REPORT_REVIEWERS, TEACHING_DOCS, isAssignmentScoped } from "../services/permissions.js";
import {
  type Pair,
  lessonContentSchema,
  lessonFromSchemeRow,
  pairAllowed,
  pairsFromAssignments,
  parseContent,
  parseRows,
  pickRows,
  schemeRowsSchema,
} from "../services/teachingDocs.js";

/**
 * Schemes of work and lesson plans. A teacher works on their own documents; leadership and the director of
 * studies may read everyone's, and leadership may also correct or remove them.
 */
export const teachingRouter = Router();
teachingRouter.use(requireRole(...TEACHING_DOCS));

const MAX_SCHEMES = 100;
const MAX_LESSONS = 1500;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const readsAll = (req: Request) => REPORT_REVIEWERS.includes(req.user!.role);
const editsAll = (req: Request) => LEADERSHIP.includes(req.user!.role);
const readWhere = (req: Request, schoolId: string) => (readsAll(req) ? { schoolId } : { schoolId, authorId: req.user!.id });
const editWhere = (req: Request, schoolId: string) => (editsAll(req) ? { schoolId } : { schoolId, authorId: req.user!.id });

/** A scoped teacher's assigned subject and class pairs; null means no restriction. */
async function allowedPairs(req: Request): Promise<Pair[] | null> {
  if (!isAssignmentScoped(req.user!.role)) return null;
  const rows = await prisma.teacherAssignment.findMany({
    where: { teacherId: req.user!.id },
    select: { subjectId: true, stream: { select: { classLevelId: true } } },
  });
  return pairsFromAssignments(rows);
}

const authorSelect = { select: { id: true, firstName: true, lastName: true } } as const;
const refsInclude = {
  subject: { select: { id: true, name: true, code: true } },
  classLevel: { select: { id: true, name: true } },
  term: { select: { id: true, name: true, academicYear: { select: { name: true } } } },
  author: authorSelect,
} as const;

/** Every id must belong to the caller's own school. Returns a message, or null when all is well. */
async function refsProblem(schoolId: string, r: { subjectId: string; classLevelId: string; termId: string }): Promise<string | null> {
  const [subject, level, term] = await Promise.all([
    prisma.subject.findFirst({ where: { id: r.subjectId, schoolId }, select: { id: true } }),
    prisma.classLevel.findFirst({ where: { id: r.classLevelId, schoolId }, select: { id: true } }),
    prisma.term.findFirst({ where: { id: r.termId, academicYear: { schoolId } }, select: { id: true } }),
  ]);
  if (!subject) return "That learning area was not found in this school.";
  if (!level) return "That class was not found in this school.";
  if (!term) return "That term was not found in this school.";
  return null;
}

const idOf = (v: unknown) => z.string().min(1).max(40).safeParse(v);
const filters = z.object({
  termId: z.string().min(1).max(40).optional(),
  subjectId: z.string().min(1).max(40).optional(),
  classLevelId: z.string().min(1).max(40).optional(),
});

type SchemeRecord = Awaited<ReturnType<typeof loadScheme>>;
async function loadScheme(where: object) {
  return prisma.schemeOfWork.findFirst({ where, include: refsInclude });
}

const presentScheme = (s: NonNullable<SchemeRecord>, withRows: boolean) => {
  const rows = parseRows(s.rows);
  return {
    id: s.id,
    title: s.title,
    subject: s.subject,
    classLevel: s.classLevel,
    term: { id: s.term.id, name: s.term.name, year: s.term.academicYear.name },
    author: s.author,
    rowCount: rows.length,
    ...(withRows ? { rows } : {}),
    updatedAt: s.updatedAt,
  };
};

type LessonRecord = NonNullable<Awaited<ReturnType<typeof loadLesson>>>;
async function loadLesson(where: object) {
  return prisma.lessonPlan.findFirst({ where, include: { ...refsInclude, scheme: { select: { id: true, title: true } } } });
}

const presentLesson = (l: LessonRecord, withContent: boolean) => ({
  id: l.id,
  topic: l.topic,
  date: l.date ? l.date.toISOString().slice(0, 10) : null,
  durationMinutes: l.durationMinutes,
  status: l.status,
  subject: l.subject,
  classLevel: l.classLevel,
  term: { id: l.term.id, name: l.term.name, year: l.term.academicYear.name },
  author: l.author,
  scheme: l.scheme,
  ...(withContent ? { content: parseContent(l.content) } : {}),
  updatedAt: l.updatedAt,
});

const head = z.object({
  subjectId: z.string().min(1).max(40),
  classLevelId: z.string().min(1).max(40),
  termId: z.string().min(1).max(40),
});
const schemeBody = head.extend({ title: z.string().trim().min(1).max(200), rows: schemeRowsSchema });
const lessonBody = head.extend({
  schemeId: z.string().min(1).max(40).nullable().optional(),
  date: z.string().regex(DATE_ONLY).nullable().optional(),
  topic: z.string().trim().min(1).max(200),
  durationMinutes: z.number().int().min(10).max(240).default(40),
  content: lessonContentSchema,
  status: z.enum(["DRAFT", "READY"]).default("DRAFT"),
});

const toDate = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00.000Z`) : null);

// ---- Choices for the forms ---------------------------------------------------------------------

teachingRouter.get(
  "/options",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const [subjects, classLevels, terms, pairs] = await Promise.all([
      prisma.subject.findMany({ where: { schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
      prisma.classLevel.findMany({ where: { schoolId }, orderBy: { order: "asc" }, select: { id: true, name: true, phase: true } }),
      prisma.term.findMany({
        where: { academicYear: { schoolId } },
        orderBy: [{ academicYear: { startDate: "desc" } }, { startDate: "desc" }],
        select: { id: true, name: true, academicYear: { select: { name: true, current: true } } },
      }),
      allowedPairs(req),
    ]);
    res.json({
      subjects,
      classLevels,
      terms: terms.map((t) => ({ id: t.id, name: t.name, year: t.academicYear.name, current: t.academicYear.current })),
      pairs,
      readsAll: readsAll(req),
    });
  }),
);

// ---- Schemes of work ---------------------------------------------------------------------------

teachingRouter.get(
  "/schemes",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const f = filters.safeParse(req.query);
    if (!f.success) return res.status(400).json({ error: "Invalid filter" });
    const rows = await prisma.schemeOfWork.findMany({
      where: { ...readWhere(req, schoolId), ...f.data },
      include: refsInclude,
      orderBy: { updatedAt: "desc" },
      take: 300,
    });
    res.json({ schemes: rows.map((s) => presentScheme(s, false)) });
  }),
);

teachingRouter.get(
  "/schemes/:id",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const s = await loadScheme({ id: req.params.id, ...readWhere(req, schoolId) });
    if (!s) return res.status(404).json({ error: "Scheme of work not found" });
    res.json({ scheme: presentScheme(s, true) });
  }),
);

teachingRouter.post(
  "/schemes",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const body = schemeBody.parse(req.body);
    const problem = await refsProblem(schoolId, body);
    if (problem) return res.status(400).json({ error: problem });
    if (!pairAllowed(await allowedPairs(req), body.subjectId, body.classLevelId)) {
      return res.status(403).json({ error: "You can plan only for the classes and learning areas you are assigned to." });
    }
    if ((await prisma.schemeOfWork.count({ where: { schoolId, authorId: req.user!.id } })) >= MAX_SCHEMES) {
      return res.status(409).json({ error: "You have reached the limit of schemes of work. Delete old ones first." });
    }
    const created = await prisma.schemeOfWork.create({
      data: { ...body, rows: body.rows, schoolId, authorId: req.user!.id },
      include: refsInclude,
    });
    await audit({ schoolId, userId: req.user!.id, action: "scheme.create", entity: "SchemeOfWork", entityId: created.id });
    res.status(201).json({ scheme: presentScheme(created, true) });
  }),
);

teachingRouter.put(
  "/schemes/:id",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const existing = await prisma.schemeOfWork.findFirst({ where: { id: req.params.id, ...editWhere(req, schoolId) }, select: { id: true } });
    if (!existing) return res.status(404).json({ error: "Scheme of work not found" });
    const body = schemeBody.parse(req.body);
    const problem = await refsProblem(schoolId, body);
    if (problem) return res.status(400).json({ error: problem });
    if (!pairAllowed(await allowedPairs(req), body.subjectId, body.classLevelId)) {
      return res.status(403).json({ error: "You can plan only for the classes and learning areas you are assigned to." });
    }
    const updated = await prisma.schemeOfWork.update({ where: { id: existing.id }, data: body, include: refsInclude });
    await audit({ schoolId, userId: req.user!.id, action: "scheme.update", entity: "SchemeOfWork", entityId: existing.id });
    res.json({ scheme: presentScheme(updated, true) });
  }),
);

teachingRouter.delete(
  "/schemes/:id",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const existing = await prisma.schemeOfWork.findFirst({ where: { id: req.params.id, ...editWhere(req, schoolId) }, select: { id: true, title: true } });
    if (!existing) return res.status(404).json({ error: "Scheme of work not found" });
    await prisma.schemeOfWork.delete({ where: { id: existing.id } });
    await audit({ schoolId, userId: req.user!.id, action: "scheme.delete", entity: "SchemeOfWork", entityId: existing.id, metadata: { title: existing.title } });
    res.json({ deleted: true });
  }),
);

// ---- Lesson plans ------------------------------------------------------------------------------

teachingRouter.get(
  "/lessons",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const f = filters.safeParse(req.query);
    if (!f.success) return res.status(400).json({ error: "Invalid filter" });
    const schemeId = req.query.schemeId === undefined ? undefined : idOf(req.query.schemeId);
    if (schemeId && !schemeId.success) return res.status(400).json({ error: "Invalid filter" });
    const rows = await prisma.lessonPlan.findMany({
      where: { ...readWhere(req, schoolId), ...f.data, ...(schemeId?.success ? { schemeId: schemeId.data } : {}) },
      include: { ...refsInclude, scheme: { select: { id: true, title: true } } },
      orderBy: [{ date: "desc" }, { updatedAt: "desc" }],
      take: 300,
    });
    res.json({ lessons: rows.map((l) => presentLesson(l, false)) });
  }),
);

teachingRouter.get(
  "/lessons/:id",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const l = await loadLesson({ id: req.params.id, ...readWhere(req, schoolId) });
    if (!l) return res.status(404).json({ error: "Lesson plan not found" });
    res.json({ lesson: presentLesson(l, true) });
  }),
);

/** The scheme a lesson points at must be in this school and belong to the same class and learning area. */
async function schemeProblem(schoolId: string, schemeId: string | null | undefined, body: z.infer<typeof head>): Promise<string | null> {
  if (!schemeId) return null;
  const s = await prisma.schemeOfWork.findFirst({ where: { id: schemeId, schoolId }, select: { subjectId: true, classLevelId: true, termId: true } });
  if (!s || s.subjectId !== body.subjectId || s.classLevelId !== body.classLevelId || s.termId !== body.termId) {
    return "That scheme of work does not match this class, learning area and term.";
  }
  return null;
}

teachingRouter.post(
  "/lessons",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const body = lessonBody.parse(req.body);
    const problem = (await refsProblem(schoolId, body)) ?? (await schemeProblem(schoolId, body.schemeId, body));
    if (problem) return res.status(400).json({ error: problem });
    if (!pairAllowed(await allowedPairs(req), body.subjectId, body.classLevelId)) {
      return res.status(403).json({ error: "You can plan only for the classes and learning areas you are assigned to." });
    }
    if ((await prisma.lessonPlan.count({ where: { schoolId, authorId: req.user!.id } })) >= MAX_LESSONS) {
      return res.status(409).json({ error: "You have reached the limit of lesson plans. Delete old ones first." });
    }
    const created = await prisma.lessonPlan.create({
      data: {
        schoolId,
        authorId: req.user!.id,
        subjectId: body.subjectId,
        classLevelId: body.classLevelId,
        termId: body.termId,
        schemeId: body.schemeId ?? null,
        date: toDate(body.date),
        topic: body.topic,
        durationMinutes: body.durationMinutes,
        content: body.content,
        status: body.status,
      },
      include: { ...refsInclude, scheme: { select: { id: true, title: true } } },
    });
    await audit({ schoolId, userId: req.user!.id, action: "lesson.create", entity: "LessonPlan", entityId: created.id });
    res.status(201).json({ lesson: presentLesson(created, true) });
  }),
);

teachingRouter.put(
  "/lessons/:id",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const existing = await prisma.lessonPlan.findFirst({ where: { id: req.params.id, ...editWhere(req, schoolId) }, select: { id: true } });
    if (!existing) return res.status(404).json({ error: "Lesson plan not found" });
    const body = lessonBody.parse(req.body);
    const problem = (await refsProblem(schoolId, body)) ?? (await schemeProblem(schoolId, body.schemeId, body));
    if (problem) return res.status(400).json({ error: problem });
    if (!pairAllowed(await allowedPairs(req), body.subjectId, body.classLevelId)) {
      return res.status(403).json({ error: "You can plan only for the classes and learning areas you are assigned to." });
    }
    const updated = await prisma.lessonPlan.update({
      where: { id: existing.id },
      data: {
        subjectId: body.subjectId,
        classLevelId: body.classLevelId,
        termId: body.termId,
        schemeId: body.schemeId ?? null,
        date: toDate(body.date),
        topic: body.topic,
        durationMinutes: body.durationMinutes,
        content: body.content,
        status: body.status,
      },
      include: { ...refsInclude, scheme: { select: { id: true, title: true } } },
    });
    await audit({ schoolId, userId: req.user!.id, action: "lesson.update", entity: "LessonPlan", entityId: existing.id });
    res.json({ lesson: presentLesson(updated, true) });
  }),
);

teachingRouter.delete(
  "/lessons/:id",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const existing = await prisma.lessonPlan.findFirst({ where: { id: req.params.id, ...editWhere(req, schoolId) }, select: { id: true, topic: true } });
    if (!existing) return res.status(404).json({ error: "Lesson plan not found" });
    await prisma.lessonPlan.delete({ where: { id: existing.id } });
    await audit({ schoolId, userId: req.user!.id, action: "lesson.delete", entity: "LessonPlan", entityId: existing.id, metadata: { topic: existing.topic } });
    res.json({ deleted: true });
  }),
);

/** Write lesson plans from chosen lines of a scheme, already filled with what the scheme says. */
const fromScheme = z.object({
  schemeId: z.string().min(1).max(40),
  rows: z.array(z.number().int().min(0).max(200)).min(1).max(20),
  date: z.string().regex(DATE_ONLY).nullable().optional(),
});

teachingRouter.post(
  "/lessons/from-scheme",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const body = fromScheme.parse(req.body);
    const scheme = await prisma.schemeOfWork.findFirst({ where: { id: body.schemeId, ...readWhere(req, schoolId) } });
    if (!scheme) return res.status(404).json({ error: "Scheme of work not found" });
    if (!pairAllowed(await allowedPairs(req), scheme.subjectId, scheme.classLevelId)) {
      return res.status(403).json({ error: "You can plan only for the classes and learning areas you are assigned to." });
    }
    const chosen = pickRows(parseRows(scheme.rows), body.rows);
    if (chosen.length === 0) return res.status(400).json({ error: "None of those lines are in the scheme." });
    const have = await prisma.lessonPlan.count({ where: { schoolId, authorId: req.user!.id } });
    if (have + chosen.length > MAX_LESSONS) {
      return res.status(409).json({ error: "That would go over the limit of lesson plans. Delete old ones first." });
    }
    const made = await prisma.$transaction(
      chosen.map((row) => {
        const l = lessonFromSchemeRow(row);
        return prisma.lessonPlan.create({
          data: {
            schoolId,
            authorId: req.user!.id,
            subjectId: scheme.subjectId,
            classLevelId: scheme.classLevelId,
            termId: scheme.termId,
            schemeId: scheme.id,
            date: toDate(body.date),
            topic: l.topic,
            content: l.content,
          },
          select: { id: true },
        });
      }),
    );
    await audit({ schoolId, userId: req.user!.id, action: "lesson.from-scheme", entity: "SchemeOfWork", entityId: scheme.id, metadata: { count: made.length } });
    res.status(201).json({ created: made.map((m) => m.id) });
  }),
);

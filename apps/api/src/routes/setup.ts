import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { generateTempPassword } from "../services/schoolDefaults.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { CBE_DEFAULT_BOUNDARIES, KCSE_DEFAULT_BOUNDARIES } from "../services/grading.js";

export const setupRouter = Router();

const admin = requireRole("SCHOOL_ADMIN", "PRINCIPAL");

/** One call returning everything the admin screens and dropdowns need. */
setupRouter.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const [school, classLevels, subjects, departments, gradeScales, academicYears, staff] = await Promise.all([
      prisma.school.findUnique({ where: { id: schoolId } }),
      prisma.classLevel.findMany({
        where: { schoolId },
        orderBy: { order: "asc" },
        include: { streams: { orderBy: { name: "asc" } } },
      }),
      prisma.subject.findMany({ where: { schoolId }, orderBy: { code: "asc" }, include: { department: true } }),
      prisma.department.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
      prisma.gradeScale.findMany({
        where: { schoolId },
        orderBy: { name: "asc" },
        include: { boundaries: { orderBy: { minPercent: "desc" } } },
      }),
      prisma.academicYear.findMany({
        where: { schoolId },
        orderBy: { startDate: "desc" },
        include: { terms: { orderBy: { startDate: "asc" } } },
      }),
      prisma.user.findMany({
        where: { schoolId },
        orderBy: { lastName: "asc" },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          active: true,
          assignments: { include: { subject: true, stream: { include: { classLevel: true } } } },
        },
      }),
    ]);
    res.json({ school, classLevels, subjects, departments, gradeScales, academicYears, staff });
  }),
);

/** Assignments for the signed-in teacher, used to restrict the marks-entry pickers. */
setupRouter.get(
  "/my-assignments",
  asyncHandler(async (req, res) => {
    const assignments = await prisma.teacherAssignment.findMany({
      where: { teacherId: req.user!.id },
      include: { subject: true, stream: { include: { classLevel: true } } },
    });
    res.json({ assignments });
  }),
);

// ---- Classes, streams, departments, subjects --------------------------------------------------

setupRouter.post(
  "/class-levels",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = z.object({ name: z.string().min(1), order: z.number().int().min(0) }).parse(req.body);
    const exists = await prisma.classLevel.findUnique({ where: { schoolId_name: { schoolId, name: data.name } } });
    if (exists) return res.status(409).json({ error: "A class with that name already exists" });
    const classLevel = await prisma.classLevel.create({ data: { ...data, schoolId } });
    await audit({ schoolId, userId: req.user!.id, action: "classLevel.create", entity: "ClassLevel", entityId: classLevel.id });
    res.status(201).json({ classLevel });
  }),
);

setupRouter.post(
  "/streams",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = z.object({ classLevelId: z.string().min(1), name: z.string().min(1) }).parse(req.body);
    const level = await prisma.classLevel.findFirst({ where: { id: data.classLevelId, schoolId } });
    if (!level) return res.status(400).json({ error: "Class not found" });
    const exists = await prisma.stream.findUnique({
      where: { classLevelId_name: { classLevelId: level.id, name: data.name } },
    });
    if (exists) return res.status(409).json({ error: "That stream already exists in this class" });
    const stream = await prisma.stream.create({ data });
    await audit({ schoolId, userId: req.user!.id, action: "stream.create", entity: "Stream", entityId: stream.id });
    res.status(201).json({ stream });
  }),
);

setupRouter.post(
  "/departments",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { name } = z.object({ name: z.string().min(1) }).parse(req.body);
    const exists = await prisma.department.findUnique({ where: { schoolId_name: { schoolId, name } } });
    if (exists) return res.status(409).json({ error: "Department already exists" });
    const department = await prisma.department.create({ data: { schoolId, name } });
    res.status(201).json({ department });
  }),
);

const subjectSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  departmentId: z.string().optional().nullable(),
  compulsory: z.boolean().default(false),
});

setupRouter.post(
  "/subjects",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = subjectSchema.parse(req.body);
    const exists = await prisma.subject.findUnique({ where: { schoolId_code: { schoolId, code: data.code } } });
    if (exists) return res.status(409).json({ error: "A subject with that code already exists" });
    const subject = await prisma.subject.create({
      data: { ...data, departmentId: data.departmentId || null, schoolId },
    });
    await audit({ schoolId, userId: req.user!.id, action: "subject.create", entity: "Subject", entityId: subject.id });
    res.status(201).json({ subject });
  }),
);

setupRouter.patch(
  "/subjects/:id",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = subjectSchema.partial().parse(req.body);
    const found = await prisma.subject.findFirst({ where: { id: req.params.id, schoolId } });
    if (!found) return res.status(404).json({ error: "Subject not found" });
    const subject = await prisma.subject.update({
      where: { id: found.id },
      data: { ...data, departmentId: data.departmentId === "" ? null : data.departmentId },
    });
    res.json({ subject });
  }),
);

// ---- Staff and teaching assignments ------------------------------------------------------------

const teacherSchema = z.object({
  email: z.string().email(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  // Leave blank and a temporary password is generated and shown once.
  password: z.string().min(8, "Temporary password must be at least 8 characters").optional().or(z.literal("")),
  role: z.enum(["TEACHER", "HOD", "EXAM_OFFICER", "PRINCIPAL", "SCHOOL_ADMIN"]).default("TEACHER"),
  departmentId: z.string().optional().nullable(),
});

setupRouter.post(
  "/teachers",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = teacherSchema.parse(req.body);
    const email = data.email.toLowerCase();
    if (await prisma.user.findUnique({ where: { email } })) {
      return res.status(409).json({ error: "A user with that email already exists" });
    }
    const temporaryPassword = data.password || generateTempPassword();
    const user = await prisma.user.create({
      data: {
        email,
        firstName: data.firstName,
        lastName: data.lastName,
        role: data.role,
        departmentId: data.departmentId || null,
        schoolId,
        passwordHash: await bcrypt.hash(temporaryPassword, 10),
        mustChangePassword: true,
      },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, active: true },
    });
    await audit({ schoolId, userId: req.user!.id, action: "user.create", entity: "User", entityId: user.id });
    res.status(201).json({ user, temporaryPassword });
  }),
);

setupRouter.patch(
  "/teachers/:id",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    const found = await prisma.user.findFirst({ where: { id: req.params.id, schoolId } });
    if (!found) return res.status(404).json({ error: "User not found" });
    if (found.id === req.user!.id) return res.status(400).json({ error: "You cannot deactivate your own account" });
    const user = await prisma.user.update({
      where: { id: found.id },
      data: { active },
      select: { id: true, active: true },
    });
    await audit({ schoolId, userId: req.user!.id, action: active ? "user.activate" : "user.deactivate", entity: "User", entityId: found.id });
    res.json({ user });
  }),
);

/** Gives a colleague a new temporary password (they must change it at their next sign-in). */
setupRouter.post(
  "/teachers/:id/reset-password",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const found = await prisma.user.findFirst({ where: { id: req.params.id, schoolId } });
    if (!found) return res.status(404).json({ error: "User not found" });
    if (found.id === req.user!.id) return res.status(400).json({ error: "Use Change password for your own account" });
    const temporaryPassword = generateTempPassword();
    await prisma.user.update({
      where: { id: found.id },
      data: { passwordHash: await bcrypt.hash(temporaryPassword, 10), mustChangePassword: true },
    });
    await audit({ schoolId, userId: req.user!.id, action: "user.reset_password", entity: "User", entityId: found.id });
    res.json({ email: found.email, temporaryPassword });
  }),
);

const assignmentSchema = z.object({
  teacherId: z.string().min(1),
  subjectId: z.string().min(1),
  streamId: z.string().min(1),
});

setupRouter.post(
  "/assignments",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = assignmentSchema.parse(req.body);
    const [teacher, subject, stream] = await Promise.all([
      prisma.user.findFirst({ where: { id: data.teacherId, schoolId } }),
      prisma.subject.findFirst({ where: { id: data.subjectId, schoolId } }),
      prisma.stream.findFirst({ where: { id: data.streamId, classLevel: { schoolId } } }),
    ]);
    if (!teacher || !subject || !stream) return res.status(400).json({ error: "Teacher, subject or stream not found" });
    const exists = await prisma.teacherAssignment.findUnique({
      where: { teacherId_subjectId_streamId: data },
    });
    if (exists) return res.status(409).json({ error: "That assignment already exists" });
    const assignment = await prisma.teacherAssignment.create({ data });
    await audit({ schoolId, userId: req.user!.id, action: "assignment.create", entity: "TeacherAssignment", entityId: assignment.id });
    res.status(201).json({ assignment });
  }),
);

setupRouter.delete(
  "/assignments/:id",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const found = await prisma.teacherAssignment.findFirst({
      where: { id: req.params.id, teacher: { schoolId } },
    });
    if (!found) return res.status(404).json({ error: "Assignment not found" });
    await prisma.teacherAssignment.delete({ where: { id: found.id } });
    await audit({ schoolId, userId: req.user!.id, action: "assignment.delete", entity: "TeacherAssignment", entityId: found.id });
    res.json({ ok: true });
  }),
);

// ---- Grading ------------------------------------------------------------------------------------

const boundarySchema = z.object({
  grade: z.string().trim().min(1),
  minPercent: z.number().min(0).max(100),
  points: z.number().nullable().optional(),
  descriptor: z.string().nullable().optional(),
});

const scalePolicySchema = z.object({
  rounding: z.enum(["HALF_UP", "HALF_EVEN", "FLOOR", "CEIL"]),
  decimals: z.number().int().min(0).max(3),
  rankingPolicy: z.enum(["COMPETITION", "DENSE", "NONE"]),
});

function checkBoundaries(b: z.infer<typeof boundarySchema>[]): string | null {
  if (b.length < 2) return "A grading scale needs at least two grades";
  if (!b.some((x) => x.minPercent === 0)) return "One grade must start at 0% so every score gets a grade";
  if (new Set(b.map((x) => x.grade)).size !== b.length) return "Grade names must be unique";
  if (new Set(b.map((x) => x.minPercent)).size !== b.length) return "Two grades cannot start at the same percentage";
  return null;
}

const createScaleSchema = scalePolicySchema.extend({
  name: z.string().min(1),
  curriculum: z.enum(["KCSE_844", "CBC_CBE"]),
  boundaries: z.array(boundarySchema).optional(),
});

setupRouter.post(
  "/grade-scales",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = createScaleSchema.parse(req.body);
    const boundaries =
      data.boundaries ?? (data.curriculum === "KCSE_844" ? KCSE_DEFAULT_BOUNDARIES : CBE_DEFAULT_BOUNDARIES);
    const problem = checkBoundaries(boundaries);
    if (problem) return res.status(400).json({ error: problem });
    if (await prisma.gradeScale.findUnique({ where: { schoolId_name: { schoolId, name: data.name } } })) {
      return res.status(409).json({ error: "A grading scale with that name already exists" });
    }
    const scale = await prisma.gradeScale.create({
      data: {
        schoolId,
        name: data.name,
        curriculum: data.curriculum,
        rounding: data.rounding,
        decimals: data.decimals,
        rankingPolicy: data.rankingPolicy,
        boundaries: {
          create: boundaries.map((b) => ({
            grade: b.grade,
            minPercent: b.minPercent,
            points: b.points ?? null,
            descriptor: b.descriptor ?? null,
          })),
        },
      },
      include: { boundaries: true },
    });
    await audit({ schoolId, userId: req.user!.id, action: "gradeScale.create", entity: "GradeScale", entityId: scale.id });
    res.status(201).json({ gradeScale: scale });
  }),
);

const updateScaleSchema = scalePolicySchema.extend({
  name: z.string().min(1),
  boundaries: z.array(boundarySchema),
});

setupRouter.put(
  "/grade-scales/:id",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = updateScaleSchema.parse(req.body);
    const problem = checkBoundaries(data.boundaries);
    if (problem) return res.status(400).json({ error: problem });
    const found = await prisma.gradeScale.findFirst({ where: { id: req.params.id, schoolId } });
    if (!found) return res.status(404).json({ error: "Grading scale not found" });

    // Changing a scale that exams already use changes how their results read, so we record it.
    const usedBy = await prisma.exam.count({ where: { gradeScaleId: found.id } });

    const [, scale] = await prisma.$transaction([
      prisma.gradeBoundary.deleteMany({ where: { gradeScaleId: found.id } }),
      prisma.gradeScale.update({
        where: { id: found.id },
        data: {
          name: data.name,
          rounding: data.rounding,
          decimals: data.decimals,
          rankingPolicy: data.rankingPolicy,
          boundaries: {
            create: data.boundaries.map((b) => ({
              grade: b.grade,
              minPercent: b.minPercent,
              points: b.points ?? null,
              descriptor: b.descriptor ?? null,
            })),
          },
        },
        include: { boundaries: { orderBy: { minPercent: "desc" } } },
      }),
    ]);
    await audit({
      schoolId,
      userId: req.user!.id,
      action: "gradeScale.update",
      entity: "GradeScale",
      entityId: found.id,
      metadata: { examsAffected: usedBy },
    });
    res.json({ gradeScale: scale, examsAffected: usedBy });
  }),
);

// ---- Academic calendar --------------------------------------------------------------------------

const yearSchema = z.object({
  name: z.string().min(1),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  current: z.boolean().default(false),
  terms: z
    .array(z.object({ name: z.string().min(1), startDate: z.coerce.date(), endDate: z.coerce.date() }))
    .min(1),
});

setupRouter.post(
  "/academic-years",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = yearSchema.parse(req.body);
    if (await prisma.academicYear.findUnique({ where: { schoolId_name: { schoolId, name: data.name } } })) {
      return res.status(409).json({ error: "That academic year already exists" });
    }
    if (data.current) {
      await prisma.academicYear.updateMany({ where: { schoolId }, data: { current: false } });
    }
    const year = await prisma.academicYear.create({
      data: {
        schoolId,
        name: data.name,
        startDate: data.startDate,
        endDate: data.endDate,
        current: data.current,
        terms: { create: data.terms },
      },
      include: { terms: true },
    });
    await audit({ schoolId, userId: req.user!.id, action: "academicYear.create", entity: "AcademicYear", entityId: year.id });
    res.status(201).json({ academicYear: year });
  }),
);

// ---- Subject enrolment (electives) -----------------------------------------------------------

/** Learners in a class with whether each takes this subject. Compulsory subjects apply to all. */
setupRouter.get(
  "/subjects/:id/enrolment",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const streamId = typeof req.query.streamId === "string" ? req.query.streamId : "";
    const subject = await prisma.subject.findFirst({ where: { id: req.params.id, schoolId } });
    if (!subject) return res.status(404).json({ error: "Subject not found" });
    if (!streamId) return res.status(400).json({ error: "streamId is required" });
    const students = await prisma.student.findMany({
      where: { schoolId, active: true, streamId },
      orderBy: { lastName: "asc" },
      include: { subjects: { where: { subjectId: subject.id }, select: { id: true } } },
    });
    res.json({
      subject: { id: subject.id, name: subject.name, compulsory: subject.compulsory },
      students: students.map((s) => ({
        studentId: s.id,
        admissionNumber: s.admissionNumber,
        name: `${s.firstName} ${s.lastName}`,
        enrolled: subject.compulsory || s.subjects.length > 0,
      })),
    });
  }),
);

const enrolmentSchema = z.object({ streamId: z.string().min(1), studentIds: z.array(z.string()).max(1000) });

/** Replaces who takes an elective within one class. Learners in other classes are untouched. */
setupRouter.put(
  "/subjects/:id/enrolment",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { streamId, studentIds } = enrolmentSchema.parse(req.body);
    const subject = await prisma.subject.findFirst({ where: { id: req.params.id, schoolId } });
    if (!subject) return res.status(404).json({ error: "Subject not found" });
    if (subject.compulsory) {
      return res.status(409).json({ error: "This subject is compulsory, so every learner takes it. Make it an elective first." });
    }

    const inClass = await prisma.student.findMany({
      where: { schoolId, active: true, streamId },
      select: { id: true },
    });
    const classIds = new Set(inClass.map((s) => s.id));
    const wanted = [...new Set(studentIds)].filter((id) => classIds.has(id));
    const wantedSet = new Set(wanted);

    const existing = await prisma.studentSubject.findMany({
      where: { subjectId: subject.id, studentId: { in: [...classIds] } },
      select: { studentId: true },
    });
    const existingSet = new Set(existing.map((e) => e.studentId));
    const toRemove = [...existingSet].filter((id) => !wantedSet.has(id));
    const toAdd = wanted.filter((id) => !existingSet.has(id));

    await prisma.$transaction([
      prisma.studentSubject.deleteMany({ where: { subjectId: subject.id, studentId: { in: toRemove } } }),
      prisma.studentSubject.createMany({
        data: toAdd.map((studentId) => ({ studentId, subjectId: subject.id })),
        skipDuplicates: true,
      }),
    ]);

    // Newly enrolled learners appear as "not entered" in exams that are already open.
    if (toAdd.length > 0) {
      const openSubjects = await prisma.examSubject.findMany({
        where: { subjectId: subject.id, exam: { schoolId, status: { in: ["OPEN", "MARKING"] } } },
        select: { id: true },
      });
      if (openSubjects.length > 0) {
        await prisma.mark.createMany({
          data: openSubjects.flatMap((es) => toAdd.map((studentId) => ({ examSubjectId: es.id, studentId, status: "MISSING" as const }))),
          skipDuplicates: true,
        });
      }
    }

    await audit({
      schoolId,
      userId: req.user!.id,
      action: "subject.enrolment",
      entity: "Subject",
      entityId: subject.id,
      metadata: { streamId, added: toAdd.length, removed: toRemove.length },
    });
    res.json({ enrolled: wanted.length, added: toAdd.length, removed: toRemove.length });
  }),
);

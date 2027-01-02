import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { classDeleteBlocker } from "../services/classDelete.js";
import { SCHOOL_TYPES, curriculumOf, generateTempPassword, nextLevel, type SchoolType } from "../services/schoolDefaults.js";
import { applySchoolType } from "../services/onboarding.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { CBE_DEFAULT_BOUNDARIES, KCSE_DEFAULT_BOUNDARIES } from "../services/grading.js";
import { schoolsOnly } from "../middleware/subscription.js";
import { LEADERSHIP, canCreateRole, canManageAccount } from "../services/permissions.js";

export const setupRouter = Router();

const admin = requireRole(...LEADERSHIP);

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
        include: {
          streams: { orderBy: { name: "asc" } },
          offered: { select: { subjectId: true } },
        },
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
          departmentId: true,
          department: { select: { id: true, name: true } },
          assignments: { include: { subject: true, stream: { include: { classLevel: true } } } },
        },
      }),
    ]);
    // Only leadership needs colleagues' email addresses and the school's contact details; everyone else gets names.
    if (!LEADERSHIP.includes(req.user!.role) && req.user!.role !== "SUPER_ADMIN") {
      const { contactEmail: _e, contactPhone: _p, suspendedReason: _s, ...publicSchool } = school ?? ({} as NonNullable<typeof school>);
      return res.json({
        school: school ? publicSchool : school,
        classLevels,
        subjects,
        departments,
        gradeScales,
        academicYears,
        staff: staff.map(({ email: _mail, ...rest }) => rest),
      });
    }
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
  // Decides which subjects can make up a KCSE mean grade (best seven).
  group: z.enum(["COMPULSORY", "SCIENCE", "HUMANITY", "APPLIED", "OTHER"]).optional(),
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
    if (data.departmentId) {
      const dept = await prisma.department.findFirst({ where: { id: data.departmentId, schoolId }, select: { id: true } });
      if (!dept) return res.status(400).json({ error: "Department not found" });
    }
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
    if (data.departmentId) {
      const dept = await prisma.department.findFirst({ where: { id: data.departmentId, schoolId }, select: { id: true } });
      if (!dept) return res.status(400).json({ error: "Department not found" });
    }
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
  role: z
    .enum(["TEACHER", "HOD", "EXAM_OFFICER", "REGISTRAR", "BURSAR", "DIRECTOR_OF_STUDIES", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SCHOOL_ADMIN"])
    .default("TEACHER"),
  departmentId: z.string().optional().nullable(),
});

setupRouter.post(
  "/teachers",
  schoolsOnly,
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = teacherSchema.parse(req.body);
    if (!canCreateRole(req.user!.role, data.role)) {
      return res.status(403).json({ error: "Only the principal or school administrator can create administrator accounts" });
    }
    const email = data.email.toLowerCase();
    if (await prisma.user.findUnique({ where: { email } })) {
      return res.status(409).json({ error: "A user with that email already exists" });
    }
    if (data.departmentId) {
      const dept = await prisma.department.findFirst({ where: { id: data.departmentId, schoolId }, select: { id: true } });
      if (!dept) return res.status(400).json({ error: "Department not found" });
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

const staffPatchSchema = z
  .object({ active: z.boolean().optional(), departmentId: z.string().nullable().optional() })
  .refine((v) => v.active !== undefined || v.departmentId !== undefined, { message: "Nothing to change" });

setupRouter.patch(
  "/teachers/:id",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const body = staffPatchSchema.parse(req.body);
    const found = await prisma.user.findFirst({ where: { id: req.params.id, schoolId } });
    if (!found) return res.status(404).json({ error: "User not found" });
    if (!canManageAccount(req.user!.role, found.role)) {
      return res.status(403).json({ error: "Only the principal or school administrator can change administrator accounts" });
    }
    if (body.active === false && found.id === req.user!.id) {
      return res.status(400).json({ error: "You cannot deactivate your own account" });
    }
    const data: { active?: boolean; departmentId?: string | null } = {};
    if (body.active !== undefined) data.active = body.active;
    if (body.departmentId !== undefined) {
      // A department can only be one of this school's own.
      if (body.departmentId) {
        const dept = await prisma.department.findFirst({ where: { id: body.departmentId, schoolId }, select: { id: true } });
        if (!dept) return res.status(400).json({ error: "Department not found" });
      }
      data.departmentId = body.departmentId || null;
    }
    const user = await prisma.user.update({
      where: { id: found.id },
      data,
      select: { id: true, active: true, departmentId: true },
    });
    if (body.active !== undefined && body.active !== found.active) {
      await audit({ schoolId, userId: req.user!.id, action: body.active ? "user.activate" : "user.deactivate", entity: "User", entityId: found.id });
    }
    if (body.departmentId !== undefined && (body.departmentId || null) !== found.departmentId) {
      await audit({ schoolId, userId: req.user!.id, action: "user.department", entity: "User", entityId: found.id, metadata: { departmentId: body.departmentId || null } });
    }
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
    if (!canManageAccount(req.user!.role, found.role)) {
      return res.status(403).json({ error: "Only the principal or school administrator can reset an administrator's password" });
    }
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
    if (!teacher.active) return res.status(400).json({ error: "That staff account is deactivated" });
    const offered = await offeredAt(stream.classLevelId, [subject.id]);
    if (!offered.has(subject.id)) {
      return res.status(400).json({ error: `${subject.name} is not offered in this class. Change what the class offers in Setup first.` });
    }
    const exists = await prisma.teacherAssignment.findUnique({
      where: { teacherId_subjectId_streamId: data },
    });
    if (exists) return res.status(409).json({ error: "That assignment already exists" });
    const replace = req.body?.replaceExisting === true;
    if (replace) {
      await prisma.teacherAssignment.deleteMany({
        where: { subjectId: subject.id, streamId: stream.id, teacher: { schoolId } },
      });
    }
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


// ---- Class levels: stage, offered learning areas, class teachers -------------------------------

/**
 * Of these subjects, which does the class level offer? A level with no entries in the matrix has no
 * restriction, so schools set up before learning areas were tied to levels keep working.
 */
async function offeredAt(classLevelId: string, subjectIds: string[]): Promise<Set<string>> {
  const rows = await prisma.classLevelSubject.findMany({ where: { classLevelId }, select: { subjectId: true } });
  if (rows.length === 0) return new Set(subjectIds);
  const offered = new Set(rows.map((r) => r.subjectId));
  return new Set(subjectIds.filter((id) => offered.has(id)));
}

const PHASES = ["PRE_PRIMARY", "LOWER_PRIMARY", "UPPER_PRIMARY", "JUNIOR_SCHOOL", "SECONDARY_844"] as const;

setupRouter.patch(
  "/class-levels/:id",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = z
      .object({ name: z.string().trim().min(1).optional(), order: z.number().int().min(0).optional(), phase: z.enum(PHASES).optional() })
      .parse(req.body);
    const found = await prisma.classLevel.findFirst({ where: { id: req.params.id, schoolId } });
    if (!found) return res.status(404).json({ error: "Class not found" });
    if (data.name && data.name !== found.name) {
      const clash = await prisma.classLevel.findUnique({ where: { schoolId_name: { schoolId, name: data.name } } });
      if (clash) return res.status(409).json({ error: "A class with that name already exists" });
    }
    const classLevel = await prisma.classLevel.update({ where: { id: found.id }, data });
    await audit({ schoolId, userId: req.user!.id, action: "classLevel.update", entity: "ClassLevel", entityId: found.id });
    res.json({ classLevel });
  }),
);

/**
 * Deletes a class that nothing depends on. A class with learners, examinations or fee items is refused,
 * because those carry results and money. Its empty streams, teacher assignments, timetable slots and
 * learning-area offers are removed with it.
 */
setupRouter.delete(
  "/class-levels/:id",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const level = await prisma.classLevel.findFirst({ where: { id: req.params.id, schoolId } });
    if (!level) return res.status(404).json({ error: "Class not found" });
    const [learners, exams, feeItems] = await Promise.all([
      prisma.student.count({ where: { stream: { classLevelId: level.id } } }),
      prisma.exam.count({ where: { classLevelId: level.id } }),
      prisma.feeItem.count({ where: { classLevelId: level.id } }),
    ]);
    const blocker = classDeleteBlocker(level.name, { learners, exams, feeItems });
    if (blocker) return res.status(409).json({ error: blocker });
    const streams = { stream: { classLevelId: level.id } };
    await prisma.$transaction([
      prisma.lessonPlan.deleteMany({ where: { classLevelId: level.id } }),
      prisma.schemeOfWork.deleteMany({ where: { classLevelId: level.id } }),
      prisma.timetableEntry.deleteMany({ where: streams }),
      prisma.teacherAssignment.deleteMany({ where: streams }),
      prisma.stream.deleteMany({ where: { classLevelId: level.id } }),
      prisma.classLevelSubject.deleteMany({ where: { classLevelId: level.id } }),
      prisma.classLevel.delete({ where: { id: level.id } }),
    ]);
    await audit({ schoolId, userId: req.user!.id, action: "classLevel.delete", entity: "ClassLevel", entityId: level.id, metadata: { name: level.name } });
    res.json({ ok: true });
  }),
);

/** Sets exactly which learning areas a class level offers. */
setupRouter.put(
  "/class-levels/:id/subjects",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { subjectIds } = z.object({ subjectIds: z.array(z.string().min(1)).max(100) }).parse(req.body);
    const level = await prisma.classLevel.findFirst({ where: { id: req.params.id, schoolId } });
    if (!level) return res.status(404).json({ error: "Class not found" });
    const unique = [...new Set(subjectIds)];
    const valid = await prisma.subject.findMany({ where: { schoolId, id: { in: unique } }, select: { id: true } });
    if (valid.length !== unique.length) return res.status(400).json({ error: "One of the subjects was not found" });
    await prisma.$transaction([
      prisma.classLevelSubject.deleteMany({ where: { classLevelId: level.id } }),
      prisma.classLevelSubject.createMany({ data: unique.map((subjectId) => ({ classLevelId: level.id, subjectId })) }),
    ]);
    await audit({ schoolId, userId: req.user!.id, action: "classLevel.subjects", entity: "ClassLevel", entityId: level.id, metadata: { count: unique.length } });
    res.json({ ok: true, count: unique.length });
  }),
);

/** Adds the class levels, learning areas and grade scales for a school type. Never removes anything. */
setupRouter.post(
  "/apply-school-type",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { schoolType } = z.object({ schoolType: z.enum(SCHOOL_TYPES as [SchoolType, ...SchoolType[]]) }).parse(req.body);
    const school = await prisma.school.findUnique({ where: { id: schoolId } });
    if (!school) return res.status(404).json({ error: "School not found" });
    if (school.curriculum !== curriculumOf(schoolType)) {
      return res.status(409).json({
        error: "This school follows a different curriculum. Ask the platform administrator to set up a new school for that curriculum.",
      });
    }
    const result = await prisma.$transaction(
      async (tx) => {
        const r = await applySchoolType(tx, schoolId, schoolType);
        await tx.school.update({ where: { id: schoolId }, data: { schoolType } });
        return r;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
    await audit({ schoolId, userId: req.user!.id, action: "school.apply_type", entity: "School", entityId: schoolId, metadata: { schoolType, ...result } });
    res.json({ schoolType, ...result });
  }),
);

/** Names the class teacher of a stream (or clears it). */
setupRouter.put(
  "/streams/:id/class-teacher",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { teacherId } = z.object({ teacherId: z.string().min(1).nullable() }).parse(req.body);
    const stream = await prisma.stream.findFirst({ where: { id: req.params.id, classLevel: { schoolId } } });
    if (!stream) return res.status(404).json({ error: "Stream not found" });
    if (teacherId) {
      const t = await prisma.user.findFirst({ where: { id: teacherId, schoolId, active: true } });
      if (!t) return res.status(400).json({ error: "Teacher not found" });
    }
    await prisma.stream.update({ where: { id: stream.id }, data: { classTeacherId: teacherId } });
    await audit({ schoolId, userId: req.user!.id, action: "stream.class_teacher", entity: "Stream", entityId: stream.id });
    res.json({ ok: true });
  }),
);

const bulkAssignSchema = z.object({
  teacherId: z.string().min(1),
  subjectIds: z.array(z.string().min(1)).min(1).max(40),
  streamIds: z.array(z.string().min(1)).min(1).max(40),
  replaceExisting: z.boolean().optional(),
});

/**
 * Gives one teacher several subjects in several classes at once. A primary class teacher usually
 * takes every learning area in one class; a secondary teacher takes one subject across classes.
 * Combinations the class does not offer are skipped and reported, not treated as an error.
 */
setupRouter.post(
  "/assignments/bulk",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = bulkAssignSchema.parse(req.body);
    const subjectIds = [...new Set(data.subjectIds)];
    const streamIds = [...new Set(data.streamIds)];
    const [teacher, subjects, streams] = await Promise.all([
      prisma.user.findFirst({ where: { id: data.teacherId, schoolId, active: true } }),
      prisma.subject.findMany({ where: { schoolId, id: { in: subjectIds } } }),
      prisma.stream.findMany({ where: { classLevel: { schoolId }, id: { in: streamIds } } }),
    ]);
    if (!teacher) return res.status(400).json({ error: "Teacher not found" });
    if (subjects.length !== subjectIds.length || streams.length !== streamIds.length) {
      return res.status(400).json({ error: "A subject or class was not found" });
    }

    const offeredByLevel = new Map<string, Set<string>>();
    for (const levelId of new Set(streams.map((st) => st.classLevelId))) {
      offeredByLevel.set(levelId, await offeredAt(levelId, subjectIds));
    }
    const existing = await prisma.teacherAssignment.findMany({
      where: { teacherId: teacher.id, subjectId: { in: subjectIds }, streamId: { in: streamIds } },
      select: { subjectId: true, streamId: true },
    });
    const have = new Set(existing.map((e) => `${e.subjectId}|${e.streamId}`));

    const toCreate: { teacherId: string; subjectId: string; streamId: string }[] = [];
    let skippedNotOffered = 0;
    let skippedExisting = 0;
    for (const st of streams) {
      for (const sub of subjects) {
        if (!offeredByLevel.get(st.classLevelId)!.has(sub.id)) skippedNotOffered++;
        else if (have.has(`${sub.id}|${st.id}`)) skippedExisting++;
        else toCreate.push({ teacherId: teacher.id, subjectId: sub.id, streamId: st.id });
      }
    }

    await prisma.$transaction(async (tx) => {
      if (data.replaceExisting) {
        for (const c of toCreate) {
          await tx.teacherAssignment.deleteMany({
            where: { subjectId: c.subjectId, streamId: c.streamId, teacherId: { not: teacher.id } },
          });
        }
      }
      await tx.teacherAssignment.createMany({ data: toCreate, skipDuplicates: true });
    });
    await audit({
      schoolId,
      userId: req.user!.id,
      action: "assignment.bulk",
      entity: "User",
      entityId: teacher.id,
      metadata: { created: toCreate.length, skippedNotOffered, skippedExisting },
    });
    res.status(201).json({ created: toCreate.length, skippedNotOffered, skippedExisting });
  }),
);

// ---- Year-end promotion ----------------------------------------------------------------------------

const promotionSchema = z.object({
  preview: z.boolean().default(true),
  /** Learners who repeat: they stay in their current class. */
  repeatStudentIds: z.array(z.string().min(1)).max(5000).default([]),
});

/**
 * Moves every active learner up one class level, keeping their stream name (Grade 4 A becomes
 * Grade 5 A, created if missing). Learners in the last class level graduate and become inactive,
 * with their results kept. Levels are processed from the top down so nobody moves twice.
 * With preview true nothing changes and the plan is returned.
 */
setupRouter.post(
  "/promotion",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { preview, repeatStudentIds } = promotionSchema.parse(req.body);
    const repeat = new Set(repeatStudentIds);

    const levels = await prisma.classLevel.findMany({
      where: { schoolId },
      orderBy: { order: "desc" },
      include: { streams: { orderBy: { name: "asc" } } },
    });
    if (levels.length === 0) return res.status(400).json({ error: "This school has no classes yet" });
    const byOrder = [...levels].sort((a, b) => a.order - b.order);

    interface PlanRow { from: string; to: string | null; learners: number; repeating: number; createsStream: boolean }
    const plan: PlanRow[] = [];
    const moves: { streamId: string; target: { levelId: string; name: string; id?: string } | null; ids: string[] }[] = [];

    for (const level of levels) {
      const next = nextLevel(level, byOrder);
      for (const st of level.streams) {
        const active = await prisma.student.findMany({ where: { streamId: st.id, active: true }, select: { id: true } });
        const moving = active.filter((a) => !repeat.has(a.id)).map((a) => a.id);
        const repeating = active.length - moving.length;
        if (active.length === 0) continue;
        const targetStream = next?.streams.find((x) => x.name === st.name);
        plan.push({
          from: `${level.name} ${st.name}`,
          to: next ? `${next.name} ${st.name}` : null,
          learners: moving.length,
          repeating,
          createsStream: !!next && !targetStream,
        });
        moves.push({
          streamId: st.id,
          target: next ? { levelId: next.id, name: st.name, id: targetStream?.id } : null,
          ids: moving,
        });
      }
    }

    const totals = {
      promoted: plan.filter((p) => p.to).reduce((n, p) => n + p.learners, 0),
      graduating: plan.filter((p) => !p.to).reduce((n, p) => n + p.learners, 0),
      repeating: plan.reduce((n, p) => n + p.repeating, 0),
    };
    if (preview) return res.json({ preview: true, plan, totals });

    await prisma.$transaction(
      async (tx) => {
        for (const m of moves) {
          if (m.ids.length === 0) continue;
          if (!m.target) {
            await tx.student.updateMany({ where: { id: { in: m.ids } }, data: { active: false, exitReason: "GRADUATED" } });
            continue;
          }
          let targetId = m.target.id;
          if (!targetId) {
            const created = await tx.stream.create({ data: { classLevelId: m.target.levelId, name: m.target.name } });
            targetId = created.id;
          }
          await tx.student.updateMany({ where: { id: { in: m.ids } }, data: { streamId: targetId } });
        }
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
    await audit({ schoolId, userId: req.user!.id, action: "students.promote", entity: "School", entityId: schoolId, metadata: totals });
    res.json({ preview: false, plan, totals });
  }),
);

// ---- School profile ------------------------------------------------------------------------------------

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === undefined ? undefined : v === "" ? null : v));

const profileSchema = z.object({
  name: z.string().trim().min(3).max(120).optional(),
  address: optionalText(160), // e.g. "P.O. Box 102-50107, Shinyalu"
  motto: optionalText(160),
  contactEmail: z
    .string()
    .trim()
    .email()
    .optional()
    .or(z.literal(""))
    .transform((v) => (v === undefined ? undefined : v === "" ? null : v)),
  contactPhone: optionalText(40),
  county: optionalText(60),
  subCounty: optionalText(60),
  category: z.enum(["NATIONAL", "EXTRA_COUNTY", "COUNTY", "SUB_COUNTY", "PRIVATE", "PUBLIC"]).nullable().optional(),
  genderIntake: z.enum(["BOYS", "GIRLS", "MIXED"]).nullable().optional(),
  residence: z.enum(["DAY", "BOARDING", "MIXED"]).nullable().optional(),
  knecCode: optionalText(20),
  nemisCode: optionalText(20),
  principalName: optionalText(80),
  passMark: z.number().min(1).max(100).optional(),
  supportThreshold: z.number().min(1).max(100).optional(),
});

const PROFILE_SELECT = {
  id: true,
  name: true,
  code: true,
  curriculum: true,
  schoolType: true,
  address: true,
  motto: true,
  contactEmail: true,
  contactPhone: true,
  county: true,
  subCounty: true,
  category: true,
  genderIntake: true,
  residence: true,
  knecCode: true,
  nemisCode: true,
  principalName: true,
  passMark: true,
  supportThreshold: true,
} as const;

setupRouter.get(
  "/school",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: PROFILE_SELECT });
    if (!school) return res.status(404).json({ error: "School not found" });
    res.json({ school });
  }),
);

setupRouter.put(
  "/school",
  admin,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = profileSchema.parse(req.body);
    const school = await prisma.school.update({ where: { id: schoolId }, data, select: PROFILE_SELECT });
    await audit({ schoolId, userId: req.user!.id, action: "school.profile", entity: "School", entityId: schoolId });
    res.json({ school });
  }),
);

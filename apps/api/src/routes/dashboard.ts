import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { LEADERSHIP } from "../services/permissions.js";
import { markingProgress, performanceSnapshot, registrySummary, teacherTodo } from "../services/dashboard.js";
import { feeDashboard } from "../services/feeBalances.js";
import { teacherStreamIds } from "../services/results.js";

type Kind = "LEADERSHIP" | "ACADEMIC" | "HOD" | "TEACHER" | "REGISTRAR" | "BURSAR";

function kindOf(role: string): Kind {
  if (role === "SCHOOL_ADMIN" || role === "PRINCIPAL" || role === "DEPUTY_PRINCIPAL") return "LEADERSHIP";
  if (role === "DIRECTOR_OF_STUDIES" || role === "EXAM_OFFICER") return "ACADEMIC";
  if (role === "HOD") return "HOD";
  if (role === "REGISTRAR") return "REGISTRAR";
  if (role === "BURSAR") return "BURSAR";
  return "TEACHER";
}

export const dashboardRouter = Router();

dashboardRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;

    const [students, teachers, openExams, pendingReports, missingMarks, notifications] = await Promise.all([
      prisma.student.count({ where: { schoolId, active: true } }),
      prisma.user.count({ where: { schoolId, role: "TEACHER", active: true } }),
      prisma.exam.count({ where: { schoolId, status: { in: ["OPEN", "MARKING"] } } }),
      prisma.teacherReport.count({ where: { schoolId, status: "SUBMITTED" } }),
      prisma.mark.count({ where: { status: "MISSING", examSubject: { exam: { schoolId, status: { in: ["OPEN", "MARKING"] } } } } }),
      prisma.notification.findMany({
        where: { userId: req.user!.id, read: false },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
    ]);

    res.json({ students, teachers, openExams, pendingReports, missingMarks, notifications });
  }),
);

/** A getting-started list for new schools. Each step is done when the data for it exists. */
dashboardRouter.get(
  "/checklist",
  requireRole(...LEADERSHIP),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const [streams, teachers, assignments, students, exams, published] = await Promise.all([
      prisma.stream.count({ where: { classLevel: { schoolId } } }),
      prisma.user.count({ where: { schoolId, role: "TEACHER", active: true } }),
      prisma.teacherAssignment.count({ where: { teacher: { schoolId } } }),
      prisma.student.count({ where: { schoolId, active: true } }),
      prisma.exam.count({ where: { schoolId } }),
      prisma.exam.count({ where: { schoolId, status: { in: ["PUBLISHED", "CLOSED"] } } }),
    ]);
    const steps = [
      { id: "streams", title: "Add your classes", detail: "Add the streams for each class, such as Form 1 East.", to: "/setup", count: streams },
      { id: "teachers", title: "Add your teachers", detail: "Create accounts for teachers, heads of department and the exam officer.", to: "/setup", count: teachers },
      { id: "assignments", title: "Assign teachers to classes and subjects", detail: "Teachers only see the classes and subjects they are assigned.", to: "/setup", count: assignments },
      { id: "students", title: "Add your learners", detail: "Import a class list from Excel or CSV.", to: "/students", count: students },
      { id: "exam", title: "Create your first exam", detail: "Choose the term, subjects and grade scale, then open it for marking.", to: "/exams", count: exams },
      { id: "publish", title: "Publish results", detail: "Validate the marks, publish, then print report cards.", to: "/results", count: published },
    ].map((s) => ({ ...s, done: s.count > 0 }));
    res.json({ steps, complete: steps.every((s) => s.done) });
  }),
);

/**
 * A dashboard shaped for the signed-in role, built from live data. Each role gets the sections it
 * acts on: leaders the whole school, the examinations office the marking workflow, a head of
 * department their subjects, a teacher their own classes and what is left to enter, a registrar the
 * learner records. Everything is limited to what that role may see anyway.
 */
dashboardRouter.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const user = req.user!;
    const kind = kindOf(user.role);

    const [school, notifications, me] = await Promise.all([
      prisma.school.findUnique({ where: { id: schoolId }, select: { name: true, passMark: true, supportThreshold: true } }),
      prisma.notification.findMany({ where: { userId: user.id, read: false }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, message: true } }),
      prisma.user.findUnique({ where: { id: user.id }, select: { departmentId: true, department: { select: { name: true } } } }),
    ]);
    const opts = { passMark: school?.passMark ?? 50, supportThreshold: school?.supportThreshold ?? 40 };
    const body: Record<string, unknown> = { kind, school: school?.name ?? "", notifications };

    const myReports = async () => {
      const rows = await prisma.teacherReport.groupBy({ by: ["status"], where: { schoolId, authorId: user.id }, _count: true });
      return Object.fromEntries(rows.map((r) => [r.status, r._count]));
    };
    const toReview = async () => ({
      pending: await prisma.teacherReport.count({ where: { schoolId, status: "SUBMITTED" } }),
      latest: (
        await prisma.teacherReport.findMany({
          where: { schoolId, status: "SUBMITTED" },
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, title: true, createdAt: true, author: { select: { firstName: true, lastName: true } } },
        })
      ).map((r) => ({ id: r.id, title: r.title, createdAt: r.createdAt, author: `${r.author.firstName} ${r.author.lastName}` })),
    });

    if (kind === "LEADERSHIP" || kind === "ACADEMIC") {
      const [students, staff, byStatus] = await Promise.all([
        prisma.student.count({ where: { schoolId, active: true } }),
        prisma.user.count({ where: { schoolId, active: true } }),
        prisma.exam.groupBy({ by: ["status"], where: { schoolId }, _count: true }),
      ]);
      body.counts = { students, staff };
      body.workflow = Object.fromEntries(byStatus.map((r) => [r.status, r._count]));
      body.performance = await performanceSnapshot(schoolId, {}, opts);
      body.marking = await markingProgress(schoolId);
      if (kind === "LEADERSHIP" || user.role === "DIRECTOR_OF_STUDIES") body.reportsToReview = await toReview();
      else body.myReports = await myReports();
    } else if (kind === "HOD") {
      const subjects = me?.departmentId ? await prisma.subject.findMany({ where: { schoolId, departmentId: me.departmentId }, select: { id: true, code: true } }) : [];
      const scoped = subjects.length > 0;
      body.department = me?.department?.name ?? null;
      body.performance = await performanceSnapshot(schoolId, {}, { ...opts, subjectCodes: scoped ? new Set(subjects.map((x: { code: string }) => x.code)) : null });
      body.marking = await markingProgress(schoolId, scoped ? subjects.map((x: { id: string }) => x.id) : null);
      body.myReports = await myReports();
    } else if (kind === "TEACHER") {
      const streamIds = await teacherStreamIds(user.id);
      const assigned = await prisma.teacherAssignment.findMany({ where: { teacherId: user.id }, include: { subject: { select: { code: true, name: true } }, stream: { include: { classLevel: true } } } });
      body.classes = assigned.map((a: { id: string; subject: { name: string }; stream: { name: string; classLevel: { name: string } } }) => ({
        id: a.id,
        subject: a.subject.name,
        stream: `${a.stream.classLevel.name} ${a.stream.name}`,
      }));
      body.todo = await teacherTodo(schoolId, user.id);
      body.performance = streamIds.length
        ? await performanceSnapshot(schoolId, { allowedStreamIds: streamIds }, { ...opts, subjectCodes: new Set(assigned.map((a: { subject: { code: string } }) => a.subject.code)) })
        : null;
      body.myReports = await myReports();
    } else if (kind === "BURSAR") {
      // Fees are only shown if the school has the fees module on; otherwise the bursar sees an empty overview.
      body.fees = (req.disabledModules ?? []).includes("fees") ? null : await feeDashboard(schoolId);
    } else {
      body.registry = await registrySummary(schoolId);
      body.myReports = await myReports();
    }
    res.json(body);
  }),
);

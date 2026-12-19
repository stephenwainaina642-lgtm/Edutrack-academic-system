import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { LEADERSHIP } from "../services/permissions.js";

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

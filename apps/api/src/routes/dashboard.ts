import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../middleware/error.js";
import { schoolOf } from "../middleware/auth.js";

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

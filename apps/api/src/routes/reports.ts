import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { REPORT_AUTHORS, REPORT_REVIEWERS } from "../services/permissions.js";

export const reportsRouter = Router();

const REVIEWERS = REPORT_REVIEWERS;

reportsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const user = req.user!;
    const seesAll = user.role === "SUPER_ADMIN" || REPORT_REVIEWERS.includes(user.role);
    const reports = await prisma.teacherReport.findMany({
      where: { schoolId, ...(seesAll ? {} : { authorId: user.id }) },
      orderBy: { updatedAt: "desc" },
      include: { author: { select: { firstName: true, lastName: true } } },
    });
    res.json({ reports });
  }),
);

const draftSchema = z.object({
  title: z.string().min(1),
  body: z.string().min(1),
  recommendations: z.string().optional(),
});

reportsRouter.post(
  "/",
  requireRole(...REPORT_AUTHORS),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = draftSchema.parse(req.body);
    const report = await prisma.teacherReport.create({ data: { ...data, schoolId, authorId: req.user!.id } });
    await audit({ schoolId, userId: req.user!.id, action: "report.create", entity: "TeacherReport", entityId: report.id });
    res.status(201).json({ report });
  }),
);

reportsRouter.post(
  "/:id/submit",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const report = await prisma.teacherReport.findFirst({
      where: { id: req.params.id, schoolId, authorId: req.user!.id },
    });
    if (!report) return res.status(404).json({ error: "Report not found" });
    if (report.status !== "DRAFT" && report.status !== "RETURNED") {
      return res.status(409).json({ error: `A ${report.status} report cannot be submitted` });
    }
    const updated = await prisma.teacherReport.update({ where: { id: report.id }, data: { status: "SUBMITTED" } });

    const reviewers = await prisma.user.findMany({
      where: { schoolId, role: { in: [...REVIEWERS] }, active: true },
      select: { id: true },
    });
    await prisma.notification.createMany({
      data: reviewers.map((r) => ({ schoolId, userId: r.id, message: `New teacher report submitted: ${report.title}`, link: "/reports" })),
    });
    await audit({ schoolId, userId: req.user!.id, action: "report.submit", entity: "TeacherReport", entityId: report.id });
    res.json({ report: updated });
  }),
);

const reviewSchema = z.object({
  decision: z.enum(["APPROVED", "RETURNED"]),
  note: z.string().optional(),
});

reportsRouter.post(
  "/:id/review",
  requireRole(...REVIEWERS),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { decision, note } = reviewSchema.parse(req.body);
    const report = await prisma.teacherReport.findFirst({ where: { id: req.params.id, schoolId } });
    if (!report) return res.status(404).json({ error: "Report not found" });
    if (report.status !== "SUBMITTED") {
      return res.status(409).json({ error: "Only submitted reports can be reviewed" });
    }
    const updated = await prisma.teacherReport.update({
      where: { id: report.id },
      data: { status: decision, reviewerId: req.user!.id, reviewNote: note },
    });
    await prisma.notification.create({
      data: {
        schoolId,
        userId: report.authorId,
        message: `Your report "${report.title}" was ${decision.toLowerCase()}`,
        link: "/reports",
      },
    });
    await audit({
      schoolId,
      userId: req.user!.id,
      action: `report.${decision.toLowerCase()}`,
      entity: "TeacherReport",
      entityId: report.id,
    });
    res.json({ report: updated });
  }),
);

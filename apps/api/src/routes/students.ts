import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";

export const studentsRouter = Router();

studentsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const streamId = typeof req.query.streamId === "string" ? req.query.streamId : undefined;
    const students = await prisma.student.findMany({
      where: { schoolId, active: true, ...(streamId ? { streamId } : {}) },
      include: { stream: { include: { classLevel: true } } },
      orderBy: [{ stream: { classLevel: { order: "asc" } } }, { lastName: "asc" }],
    });
    res.json({ students });
  }),
);

const createSchema = z.object({
  admissionNumber: z.string().min(1),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  gender: z.enum(["M", "F"]).optional(),
  streamId: z.string().min(1),
  guardianPhone: z.string().optional(),
});

studentsRouter.post(
  "/",
  requireRole("SCHOOL_ADMIN", "PRINCIPAL", "EXAM_OFFICER"),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = createSchema.parse(req.body);
    const stream = await prisma.stream.findFirst({
      where: { id: data.streamId, classLevel: { schoolId } },
    });
    if (!stream) return res.status(400).json({ error: "Stream not found in this school" });
    const existing = await prisma.student.findUnique({
      where: { schoolId_admissionNumber: { schoolId, admissionNumber: data.admissionNumber } },
    });
    if (existing) return res.status(409).json({ error: "Admission number already exists" });
    const student = await prisma.student.create({ data: { ...data, schoolId } });
    await audit({ schoolId, userId: req.user!.id, action: "student.create", entity: "Student", entityId: student.id });
    res.status(201).json({ student });
  }),
);

studentsRouter.get(
  "/structure",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const levels = await prisma.classLevel.findMany({
      where: { schoolId },
      orderBy: { order: "asc" },
      include: { streams: { orderBy: { name: "asc" } } },
    });
    res.json({ classLevels: levels });
  }),
);

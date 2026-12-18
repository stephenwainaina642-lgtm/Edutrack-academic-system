import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { computeStudentRecord, studentScope, teacherStreamIds } from "../services/results.js";

export const studentsRouter = Router();

studentsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const streamId = typeof req.query.streamId === "string" && req.query.streamId ? req.query.streamId : undefined;
    const allowedStreamIds = req.user!.role === "TEACHER" ? await teacherStreamIds(req.user!.id) : null;
    const students = await prisma.student.findMany({
      where: { schoolId, active: true, ...studentScope({ streamId, allowedStreamIds }) },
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
  guardianEmail: z.string().email().optional(),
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

const importSchema = z.object({
  rows: z
    .array(
      z.object({
        admissionNumber: z.string().trim().min(1),
        firstName: z.string().trim().min(1),
        lastName: z.string().trim().min(1),
        gender: z.string().trim().optional(),
        className: z.string().trim().min(1),
        streamName: z.string().trim().min(1),
        guardianPhone: z.string().trim().optional(),
        guardianEmail: z.string().trim().optional(),
      }),
    )
    .min(1)
    .max(2000),
});

/** Bulk create learners. Rows that cannot be created are returned with a reason; the rest are saved. */
studentsRouter.post(
  "/import",
  requireRole("SCHOOL_ADMIN", "PRINCIPAL", "EXAM_OFFICER"),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { rows } = importSchema.parse(req.body);

    const streams = await prisma.stream.findMany({
      where: { classLevel: { schoolId } },
      include: { classLevel: true },
    });
    const streamKey = new Map(streams.map((s) => [`${s.classLevel.name}|${s.name}`.toLowerCase(), s.id]));
    const existing = await prisma.student.findMany({
      where: { schoolId, admissionNumber: { in: rows.map((r) => r.admissionNumber) } },
      select: { admissionNumber: true },
    });
    const taken = new Set(existing.map((e) => e.admissionNumber));

    const skipped: { row: number; admissionNumber: string; reason: string }[] = [];
    const toCreate: {
      schoolId: string;
      admissionNumber: string;
      firstName: string;
      lastName: string;
      gender: string | null;
      streamId: string;
      guardianPhone: string | null;
      guardianEmail: string | null;
    }[] = [];

    rows.forEach((r, i) => {
      const rowNo = i + 1;
      const streamId = streamKey.get(`${r.className}|${r.streamName}`.toLowerCase());
      if (!streamId) {
        skipped.push({ row: rowNo, admissionNumber: r.admissionNumber, reason: `No stream "${r.className} ${r.streamName}" - create it in Setup first` });
        return;
      }
      if (taken.has(r.admissionNumber)) {
        skipped.push({ row: rowNo, admissionNumber: r.admissionNumber, reason: "Admission number already exists or is repeated in the file" });
        return;
      }
      taken.add(r.admissionNumber);
      toCreate.push({
        schoolId,
        admissionNumber: r.admissionNumber,
        firstName: r.firstName,
        lastName: r.lastName,
        gender: r.gender ? r.gender.charAt(0).toUpperCase() : null,
        streamId,
        guardianPhone: r.guardianPhone || null,
        guardianEmail: r.guardianEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.guardianEmail) ? r.guardianEmail : null,
      });
    });

    if (toCreate.length > 0) await prisma.student.createMany({ data: toCreate });
    await audit({
      schoolId,
      userId: req.user!.id,
      action: "student.import",
      entity: "Student",
      metadata: { created: toCreate.length, skipped: skipped.length },
    });
    res.json({ created: toCreate.length, skipped });
  }),
);

/** A learner's results across all published exams, for the academic record PDF. */
studentsRouter.get(
  "/:id/record",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const record = await computeStudentRecord(schoolId, req.params.id);
    if (!record) return res.status(404).json({ error: "Student not found" });
    if (req.user!.role === "TEACHER") {
      const streams = await teacherStreamIds(req.user!.id);
      if (!streams.includes(record.student.streamId)) {
        return res.status(403).json({ error: "You do not teach this learner's class" });
      }
    }
    res.json(record);
  }),
);

studentsRouter.delete(
  "/:id",
  requireRole("SCHOOL_ADMIN", "PRINCIPAL"),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const found = await prisma.student.findFirst({ where: { id: req.params.id, schoolId } });
    if (!found) return res.status(404).json({ error: "Student not found" });
    // Soft delete: results from past exams must stay intact.
    await prisma.student.update({ where: { id: found.id }, data: { active: false } });
    await audit({ schoolId, userId: req.user!.id, action: "student.deactivate", entity: "Student", entityId: found.id });
    res.json({ ok: true });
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

import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { BOARDING_OFFICE, LEADERSHIP } from "../services/permissions.js";
import {
  DORM_GENDERS,
  exeatProblem,
  isOverdue,
  needsLeadership,
  nextExeatStatus,
  placementProblem,
  type ExeatAction,
  type ExeatStatus,
} from "../services/boarding.js";

export const boardingRouter = Router();

boardingRouter.use(requireRole(...BOARDING_OFFICE));
const leadership = requireRole(...LEADERSHIP);

const learnerSelect = {
  id: true,
  admissionNumber: true,
  firstName: true,
  lastName: true,
  gender: true,
  stream: { select: { name: true, classLevel: { select: { name: true } } } },
} as const;

// ---- Dormitories -----------------------------------------------------------------------------------------

async function occupancy(schoolId: string): Promise<Map<string, number>> {
  const groups = await prisma.boardingPlacement.groupBy({
    by: ["dormitoryId"],
    where: { schoolId, endedAt: null },
    _count: { _all: true },
  });
  return new Map(groups.map((g) => [g.dormitoryId, g._count._all]));
}

boardingRouter.get(
  "/dormitories",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const [dorms, occ] = await Promise.all([
      prisma.dormitory.findMany({ where: { schoolId }, orderBy: { name: "asc" } }),
      occupancy(schoolId),
    ]);
    res.json({ dormitories: dorms.map((d) => ({ ...d, occupied: occ.get(d.id) ?? 0 })) });
  }),
);

const dormBody = z.object({
  name: z.string().trim().min(1).max(60),
  gender: z.enum(DORM_GENDERS as [string, ...string[]]),
  capacity: z.number().int().min(1).max(2000),
});

boardingRouter.post(
  "/dormitories",
  leadership,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const b = dormBody.parse(req.body);
    if (await prisma.dormitory.findUnique({ where: { schoolId_name: { schoolId, name: b.name } } })) {
      return res.status(409).json({ error: "A dormitory with that name already exists." });
    }
    const dorm = await prisma.dormitory.create({ data: { ...b, schoolId } });
    await audit({ schoolId, userId: req.user!.id, action: "boarding.dorm.create", entity: "Dormitory", entityId: dorm.id, metadata: b });
    res.status(201).json(dorm);
  }),
);

boardingRouter.patch(
  "/dormitories/:id",
  leadership,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const b = dormBody.partial().extend({ active: z.boolean().optional() }).parse(req.body);
    const dorm = await prisma.dormitory.findFirst({ where: { id: req.params.id, schoolId } });
    if (!dorm) return res.status(404).json({ error: "Dormitory not found" });
    const occupied = (await occupancy(schoolId)).get(dorm.id) ?? 0;
    if (b.capacity !== undefined && b.capacity < occupied) {
      return res.status(409).json({ error: `${occupied} learners sleep here now, so the capacity cannot be below ${occupied}.` });
    }
    if (b.active === false && occupied > 0) {
      return res.status(409).json({ error: `${occupied} learners still sleep here. Move them first.` });
    }
    if (b.gender && b.gender !== dorm.gender && occupied > 0) {
      return res.status(409).json({ error: "Learners are already placed here, so its type cannot change." });
    }
    if (b.name && b.name !== dorm.name && (await prisma.dormitory.findUnique({ where: { schoolId_name: { schoolId, name: b.name } } }))) {
      return res.status(409).json({ error: "A dormitory with that name already exists." });
    }
    const updated = await prisma.dormitory.update({ where: { id: dorm.id }, data: b });
    res.json(updated);
  }),
);

/** Learners sleeping in one dormitory now. */
boardingRouter.get(
  "/dormitories/:id/occupants",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const placements = await prisma.boardingPlacement.findMany({
      where: { schoolId, dormitoryId: req.params.id, endedAt: null },
      include: { student: { select: learnerSelect } },
      orderBy: { student: { lastName: "asc" } },
    });
    res.json({ occupants: placements.map((p) => ({ placementId: p.id, bed: p.bed, since: p.since, student: p.student })) });
  }),
);

// ---- Boarders and placements -----------------------------------------------------------------------------------

/** Every active boarder, with the dormitory they sleep in now (if any). */
boardingRouter.get(
  "/boarders",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const students = await prisma.student.findMany({
      where: { schoolId, active: true, residence: "BOARDING" },
      select: {
        ...learnerSelect,
        placements: { where: { endedAt: null }, select: { id: true, bed: true, since: true, dormitory: { select: { id: true, name: true } } }, take: 1 },
      },
      orderBy: [{ stream: { classLevel: { order: "asc" } } }, { lastName: "asc" }],
    });
    res.json({
      boarders: students.map(({ placements, ...s }) => ({ ...s, placement: placements[0] ?? null })),
    });
  }),
);

const placementBody = z.object({
  studentId: z.string(),
  dormitoryId: z.string(),
  bed: z.string().trim().max(20).optional(),
});

/** Place a boarder, or move them: their current placement ends and a new one begins. */
boardingRouter.post(
  "/placements",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const b = placementBody.parse(req.body);
    const [student, dorm] = await Promise.all([
      prisma.student.findFirst({ where: { id: b.studentId, schoolId, active: true }, select: { id: true, gender: true, residence: true } }),
      prisma.dormitory.findFirst({ where: { id: b.dormitoryId, schoolId } }),
    ]);
    if (!student) return res.status(404).json({ error: "Learner not found" });
    if (!dorm) return res.status(404).json({ error: "Dormitory not found" });

    const current = await prisma.boardingPlacement.findFirst({ where: { schoolId, studentId: student.id, endedAt: null } });
    const sameDorm = current?.dormitoryId === dorm.id;
    const occupied = ((await occupancy(schoolId)).get(dorm.id) ?? 0) - (sameDorm ? 1 : 0);
    const problem = placementProblem({ dorm, occupied, learner: student });
    if (problem) return res.status(409).json({ error: problem });

    if (b.bed) {
      const taken = await prisma.boardingPlacement.findFirst({
        where: { schoolId, dormitoryId: dorm.id, bed: b.bed, endedAt: null, NOT: { studentId: student.id } },
      });
      if (taken) return res.status(409).json({ error: `Bed ${b.bed} in ${dorm.name} is already taken.` });
    }

    const now = new Date();
    const [, created] = await prisma.$transaction([
      prisma.boardingPlacement.updateMany({ where: { schoolId, studentId: student.id, endedAt: null }, data: { endedAt: now } }),
      prisma.boardingPlacement.create({ data: { schoolId, studentId: student.id, dormitoryId: dorm.id, bed: b.bed ?? null, since: now } }),
    ]);
    await audit({
      schoolId,
      userId: req.user!.id,
      action: current ? "boarding.move" : "boarding.place",
      entity: "Student",
      entityId: student.id,
      metadata: { dormitory: dorm.name, bed: b.bed ?? null },
    });
    res.status(201).json({ id: created.id });
  }),
);

boardingRouter.post(
  "/placements/:studentId/vacate",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const done = await prisma.boardingPlacement.updateMany({
      where: { schoolId, studentId: req.params.studentId, endedAt: null },
      data: { endedAt: new Date() },
    });
    if (done.count === 0) return res.status(404).json({ error: "This learner has no bed to give up." });
    await audit({ schoolId, userId: req.user!.id, action: "boarding.vacate", entity: "Student", entityId: req.params.studentId });
    res.json({ ok: true });
  }),
);

// ---- Exeats ------------------------------------------------------------------------------------------------------

boardingRouter.get(
  "/exeats",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const status = z.enum(["PENDING", "APPROVED", "REJECTED", "OUT", "RETURNED", "CANCELLED"]).optional().parse(req.query.status || undefined);
    const exeats = await prisma.exeatRequest.findMany({
      where: { schoolId, ...(status ? { status } : {}) },
      include: { student: { select: learnerSelect }, approvedBy: { select: { firstName: true, lastName: true } } },
      orderBy: [{ createdAt: "desc" }],
      take: 300,
    });
    const now = new Date();
    res.json({
      exeats: exeats.map((e) => ({
        id: e.id,
        reason: e.reason,
        leaveAt: e.leaveAt,
        returnBy: e.returnBy,
        returnedAt: e.returnedAt,
        status: e.status,
        overdue: isOverdue(e, now),
        approvedBy: e.approvedBy ? `${e.approvedBy.firstName} ${e.approvedBy.lastName}` : null,
        student: e.student,
      })),
    });
  }),
);

const exeatBody = z.object({
  studentId: z.string(),
  reason: z.string().trim().min(3, "Give a reason").max(300),
  leaveAt: z.string(),
  returnBy: z.string(),
});

boardingRouter.post(
  "/exeats",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const b = exeatBody.parse(req.body);
    const leaveAt = new Date(b.leaveAt);
    const returnBy = new Date(b.returnBy);
    const problem = exeatProblem({ leaveAt, returnBy });
    if (problem) return res.status(400).json({ error: problem });
    const student = await prisma.student.findFirst({ where: { id: b.studentId, schoolId, active: true }, select: { id: true, residence: true, firstName: true, lastName: true } });
    if (!student) return res.status(404).json({ error: "Learner not found" });
    if (student.residence !== "BOARDING") return res.status(400).json({ error: "Only boarders can have an exeat." });
    const open = await prisma.exeatRequest.findFirst({
      where: { schoolId, studentId: student.id, status: { in: ["PENDING", "APPROVED", "OUT"] } },
    });
    if (open) return res.status(409).json({ error: "This learner already has an exeat that is not finished." });
    const exeat = await prisma.exeatRequest.create({
      data: { schoolId, studentId: student.id, reason: b.reason, leaveAt, returnBy },
    });
    await audit({ schoolId, userId: req.user!.id, action: "boarding.exeat.create", entity: "ExeatRequest", entityId: exeat.id });
    // Leadership approve exeats, so tell them one is waiting. Never fail the request over a notification.
    try {
      const approvers = await prisma.user.findMany({
        where: { schoolId, active: true, role: { in: [...LEADERSHIP] }, id: { not: req.user!.id } },
        select: { id: true },
      });
      if (approvers.length) {
        await prisma.notification.createMany({
          data: approvers.map((u) => ({
            schoolId,
            userId: u.id,
            message: `Exeat request for ${student.firstName} ${student.lastName} is waiting for approval`,
            link: "/boarding",
          })),
        });
      }
    } catch {
      /* the exeat is saved; the bell is a convenience */
    }
    res.status(201).json({ id: exeat.id });
  }),
);

boardingRouter.post(
  "/exeats/:id/action",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { action } = z.object({ action: z.enum(["approve", "reject", "cancel", "out", "returned"]) }).parse(req.body);
    const typed = action as ExeatAction;
    if (needsLeadership(typed) && !LEADERSHIP.includes(req.user!.role)) {
      return res.status(403).json({ error: "Only the principal, deputy or school administrator can approve or decline an exeat." });
    }
    const exeat = await prisma.exeatRequest.findFirst({ where: { id: req.params.id, schoolId } });
    if (!exeat) return res.status(404).json({ error: "Exeat not found" });
    const next = nextExeatStatus(exeat.status as ExeatStatus, typed);
    if (!next) return res.status(409).json({ error: "That cannot be done at this stage." });
    await prisma.exeatRequest.update({
      where: { id: exeat.id },
      data: {
        status: next,
        ...(typed === "approve" || typed === "reject" ? { approvedById: req.user!.id } : {}),
        ...(typed === "returned" ? { returnedAt: new Date() } : {}),
      },
    });
    await audit({ schoolId, userId: req.user!.id, action: `boarding.exeat.${typed}`, entity: "ExeatRequest", entityId: exeat.id });
    res.json({ status: next });
  }),
);

// ---- Summary -----------------------------------------------------------------------------------------------------------

boardingRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const [dorms, occ, boarders, placed, pending, out] = await Promise.all([
      prisma.dormitory.findMany({ where: { schoolId, active: true }, orderBy: { name: "asc" } }),
      occupancy(schoolId),
      prisma.student.count({ where: { schoolId, active: true, residence: "BOARDING" } }),
      prisma.boardingPlacement.count({ where: { schoolId, endedAt: null, student: { active: true, residence: "BOARDING" } } }),
      prisma.exeatRequest.count({ where: { schoolId, status: "PENDING" } }),
      prisma.exeatRequest.findMany({
        where: { schoolId, status: "OUT" },
        include: { student: { select: learnerSelect } },
        orderBy: { returnBy: "asc" },
      }),
    ]);
    const now = new Date();
    res.json({
      boarders,
      placed,
      unplaced: Math.max(0, boarders - placed),
      beds: dorms.reduce((n, d) => n + d.capacity, 0),
      dormitories: dorms.map((d) => ({ id: d.id, name: d.name, gender: d.gender, capacity: d.capacity, occupied: occ.get(d.id) ?? 0 })),
      pendingExeats: pending,
      out: out.map((e) => ({
        id: e.id,
        returnBy: e.returnBy,
        overdue: isOverdue(e, now),
        student: e.student,
      })),
    });
  }),
);

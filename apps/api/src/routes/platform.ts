import { extendPaidUntil, subscriptionState } from "../services/billing.js";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole } from "../middleware/auth.js";
import { provisionSchool } from "../services/onboarding.js";
import { MODULES, cleanDisabled } from "../services/modules.js";
import { PLANS, audienceOf, disabledForPlan, isCustomised, planById } from "../services/plans.js";
import { attentionList, monthlyGrowth } from "../services/platformInsights.js";
import { issueInvite } from "./invites.js";
import {
  SCHOOL_CODE_PATTERN,
  SCHOOL_TYPES,
  generateTempPassword,
  makeSchoolCode,
  type SchoolType,
} from "../services/schoolDefaults.js";

/** Platform administration for the people who run EduTrack. Only SUPER_ADMIN gets past this. */
export const platformRouter = Router();
platformRouter.use(requireRole());

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}

platformRouter.get(
  "/stats",
  asyncHandler(async (_req, res) => {
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [active, suspended, students, staff, publishedExams, byType, newSchools, pendingInvites] = await Promise.all([
      prisma.school.count({ where: { status: "ACTIVE" } }),
      prisma.school.count({ where: { status: "SUSPENDED" } }),
      prisma.student.count({ where: { active: true } }),
      prisma.user.count({ where: { schoolId: { not: null }, active: true } }),
      prisma.exam.count({ where: { status: { in: ["PUBLISHED", "CLOSED"] } } }),
      prisma.school.groupBy({ by: ["schoolType"], _count: { _all: true } }),
      prisma.school.count({ where: { createdAt: { gte: monthAgo } } }),
      prisma.staffInvite.count({ where: { usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } }),
    ]);
    res.json({
      activeSchools: active,
      suspendedSchools: suspended,
      students,
      staff,
      publishedExams,
      newSchools,
      pendingInvites,
      byType: Object.fromEntries(byType.map((b) => [b.schoolType, b._count._all])),
    });
  }),
);

platformRouter.get(
  "/schools",
  asyncHandler(async (_req, res) => {
    const [schools, logins] = await Promise.all([
      prisma.school.findMany({
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { students: true, users: true, exams: true } }, subscription: { select: { trialEndsAt: true, paidUntil: true } } },
      }),
      prisma.user.groupBy({ by: ["schoolId"], where: { schoolId: { not: null } }, _max: { lastLoginAt: true } }),
    ]);
    const lastLogin = new Map(logins.map((l) => [l.schoolId, l._max.lastLoginAt]));
    res.json({
      schools: schools.map((s) => ({
        id: s.id,
        name: s.name,
        code: s.code,
        county: s.county,
        curriculum: s.curriculum,
        schoolType: s.schoolType,
        status: s.status,
        suspendedReason: s.suspendedReason,
        contactEmail: s.contactEmail,
        contactPhone: s.contactPhone,
        disabledModules: s.disabledModules,
        plan: s.plan,
        planLabel: planById(s.plan)?.label ?? null,
        planCustomised: isCustomised(planById(s.plan), s.disabledModules),
        accountType: s.accountType,
        subscription: s.subscription ? { ...subscriptionState(s.subscription), trialEndsAt: s.subscription.trialEndsAt, paidUntil: s.subscription.paidUntil } : null,
        createdAt: s.createdAt,
        students: s._count.students,
        staff: s._count.users,
        exams: s._count.exams,
        lastLoginAt: lastLogin.get(s.id) ?? null,
      })),
    });
  }),
);

const grantSchema = z.object({ days: z.number().int().min(1).max(366) });

/** Adds paid days to an independent teacher, for a bank or cash payment, a goodwill extension or testing. */
platformRouter.post(
  "/schools/:id/subscription/grant",
  asyncHandler(async (req, res) => {
    const { days } = grantSchema.parse(req.body);
    const sub = await prisma.subscription.findUnique({ where: { schoolId: req.params.id } });
    if (!sub) return res.status(404).json({ error: "That school has no subscription (it is not an independent teacher)" });
    const paidUntil = extendPaidUntil(sub, days);
    await prisma.subscription.update({ where: { schoolId: sub.schoolId }, data: { paidUntil } });
    await audit({ schoolId: sub.schoolId, userId: req.user!.id, action: "billing.granted", entity: "School", entityId: sub.schoolId, metadata: { days } });
    res.json({ paidUntil, ...subscriptionState({ trialEndsAt: sub.trialEndsAt, paidUntil }) });
  }),
);

/** The optional modules a school can be given or denied. */
platformRouter.get("/modules", (_req, res) => {
  res.json({ modules: MODULES.map(({ id, label, description }) => ({ id, label, description })) });
});

/** The plans on offer, with the modules each one includes. */
platformRouter.get("/plans", (_req, res) => {
  res.json({ plans: PLANS.map(({ id, label, audience, tagline, modules }) => ({ id, label, audience, tagline, modules })) });
});

/**
 * Gives a school or a personal workspace a plan, which sets its modules to exactly what the plan includes.
 * A school takes school plans and a teacher takes teacher plans. Null only removes the plan's name and leaves the modules as they are.
 */
platformRouter.put(
  "/schools/:id/plan",
  asyncHandler(async (req, res) => {
    const { plan: planId } = z.object({ plan: z.string().nullable() }).parse(req.body);
    const found = await prisma.school.findUnique({ where: { id: req.params.id }, select: { id: true, accountType: true, plan: true, disabledModules: true } });
    if (!found) return res.status(404).json({ error: "School not found" });
    const plan = planId ? planById(planId) : null;
    if (planId && (!plan || plan.audience !== audienceOf(found.accountType))) {
      return res.status(400).json({ error: found.accountType === "INDEPENDENT_TEACHER" ? "Choose one of the teacher plans" : "Choose one of the school plans" });
    }
    const data = plan ? { plan: plan.id, disabledModules: disabledForPlan(plan) } : { plan: null };
    const updated = await prisma.school.update({ where: { id: found.id }, data, select: { plan: true, disabledModules: true } });
    await audit({
      schoolId: found.id,
      userId: req.user!.id,
      action: "school.plan",
      entity: "School",
      entityId: found.id,
      metadata: { before: found.plan, after: updated.plan, modulesBefore: found.disabledModules, modulesAfter: updated.disabledModules },
    });
    res.json({ plan: updated.plan, disabledModules: updated.disabledModules });
  }),
);

const modulesSchema = z.object({ disabled: z.array(z.string()).max(50) });

platformRouter.put(
  "/schools/:id/modules",
  asyncHandler(async (req, res) => {
    const { disabled } = modulesSchema.parse(req.body);
    const found = await prisma.school.findUnique({ where: { id: req.params.id }, select: { id: true, disabledModules: true } });
    if (!found) return res.status(404).json({ error: "School not found" });
    const next = cleanDisabled(disabled);
    await prisma.school.update({ where: { id: found.id }, data: { disabledModules: next } });
    await audit({
      schoolId: found.id,
      userId: req.user!.id,
      action: "school.modules",
      entity: "School",
      entityId: found.id,
      metadata: { before: found.disabledModules, after: next },
    });
    res.json({ disabledModules: next });
  }),
);

/** Monitoring view: who is active, who needs attention, how the platform is growing and what just happened. */
platformRouter.get(
  "/overview",
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const [schools, logins, recent] = await Promise.all([
      prisma.school.findMany({
        select: { id: true, name: true, status: true, createdAt: true, _count: { select: { students: true } } },
      }),
      prisma.user.groupBy({ by: ["schoolId"], where: { schoolId: { not: null } }, _max: { lastLoginAt: true } }),
      prisma.auditLog.findMany({
        where: { action: { not: "auth.login" } },
        orderBy: { createdAt: "desc" },
        take: 12,
        include: { school: { select: { name: true } }, user: { select: { firstName: true, lastName: true } } },
      }),
    ]);
    const lastLogin = new Map(logins.map((l) => [l.schoolId, l._max.lastLoginAt]));
    const snapshots = schools.map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      createdAt: s.createdAt,
      students: s._count.students,
      lastLoginAt: lastLogin.get(s.id) ?? null,
    }));
    res.json({
      weeklyActive: snapshots.filter((s) => s.lastLoginAt && s.lastLoginAt >= weekAgo).length,
      neverSignedIn: snapshots.filter((s) => !s.lastLoginAt).length,
      growth: monthlyGrowth(snapshots.map((s) => s.createdAt), now, 6),
      attention: attentionList(snapshots, now).map(({ schoolId, name, reason }) => ({ schoolId, name, reason })),
      recent: recent.map((r) => ({
        id: r.id,
        action: r.action,
        school: r.school?.name ?? null,
        user: r.user ? `${r.user.firstName} ${r.user.lastName}` : null,
        createdAt: r.createdAt,
      })),
    });
  }),
);

const createSchema = z.object({
  name: z.string().trim().min(3, "Enter the school's full name"),
  code: z.string().trim().toUpperCase().regex(SCHOOL_CODE_PATTERN, "Use 3 to 12 letters, numbers or dashes").optional().or(z.literal("")),
  county: z.string().trim().optional(),
  schoolType: z.enum(SCHOOL_TYPES as [SchoolType, ...SchoolType[]]).optional(),
  // Older clients send only a curriculum: 8-4-4 means secondary, CBC means junior school.
  curriculum: z.enum(["KCSE_844", "CBC_CBE"]).optional(),
  contactEmail: z.string().trim().email().optional().or(z.literal("")),
  contactPhone: z.string().trim().optional(),
  year: z.number().int().min(2020).max(2100).optional(),
  /** A school plan id. Left out, the school starts with every module on. */
  plan: z.string().optional(),
  /** LINK (default): the administrator opens a one-time link and chooses their own password. */
  adminAccess: z.enum(["LINK", "PASSWORD"]).default("LINK"),
  admin: z.object({
    firstName: z.string().trim().min(1),
    lastName: z.string().trim().min(1),
    email: z.string().trim().email().toLowerCase(),
  }),
});

/** Creates a school with its defaults and a first administrator. The temporary password is returned once. */
platformRouter.post(
  "/schools",
  asyncHandler(async (req, res) => {
    const data = createSchema.parse(req.body);
    const plan = data.plan ? planById(data.plan) : null;
    if (data.plan && (!plan || plan.audience !== "SCHOOL")) return res.status(400).json({ error: "Choose one of the school plans" });
    const schoolType: SchoolType = data.schoolType ?? (data.curriculum === "CBC_CBE" ? "JUNIOR" : "SECONDARY_844");
    if (await prisma.user.findUnique({ where: { email: data.admin.email } })) {
      return res.status(409).json({ error: "A user with that email already exists" });
    }

    let code = data.code || "";
    if (code) {
      if (await prisma.school.findUnique({ where: { code } })) {
        return res.status(409).json({ error: "That school code is already in use" });
      }
    } else {
      for (let i = 0; i < 10 && !code; i++) {
        const candidate = makeSchoolCode(data.name);
        if (!(await prisma.school.findUnique({ where: { code: candidate } }))) code = candidate;
      }
      if (!code) return res.status(500).json({ error: "Could not generate a unique school code. Enter one yourself." });
    }

    const useLink = data.adminAccess === "LINK";
    const temporaryPassword = useLink ? null : generateTempPassword();
    const passwordHash = temporaryPassword ? await bcrypt.hash(temporaryPassword, 10) : null;
    try {
      const { school, admin } = await prisma.$transaction(
        async (tx) => {
          const made = await provisionSchool(tx, {
            name: data.name,
            code,
            county: data.county,
            schoolType,
            contactEmail: data.contactEmail,
            contactPhone: data.contactPhone,
            year: data.year ?? new Date().getFullYear(),
            ...(passwordHash ? { admin: { ...data.admin, passwordHash } } : {}),
          });
          if (plan) await tx.school.update({ where: { id: made.school.id }, data: { plan: plan.id, disabledModules: disabledForPlan(plan) } });
          return made;
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
      await audit({ schoolId: school.id, userId: req.user!.id, action: "school.create", entity: "School", entityId: school.id, metadata: { code, adminAccess: data.adminAccess, plan: plan?.id ?? null } });
      const summary = { id: school.id, name: school.name, code: school.code, curriculum: school.curriculum, schoolType: school.schoolType };
      if (!useLink) return res.status(201).json({ school: summary, admin, temporaryPassword });
      const issued = await issueInvite({ schoolId: school.id, createdById: req.user!.id, actorRole: req.user!.role, data: { ...data.admin, role: "SCHOOL_ADMIN" } });
      if (!issued.ok) return res.status(201).json({ school: summary, inviteError: issued.message });
      res.status(201).json({ school: summary, invite: issued.invite, inviteToken: issued.token });
    } catch (e) {
      if (isUniqueViolation(e)) return res.status(409).json({ error: "That school code or admin email is already in use" });
      throw e;
    }
  }),
);

/** A fresh setup link for a school whose administrator never joined or lost their link. */
platformRouter.post(
  "/schools/:id/admin-invite",
  asyncHandler(async (req, res) => {
    const data = z
      .object({ firstName: z.string().trim().min(1), lastName: z.string().trim().min(1), email: z.string().trim().email().toLowerCase() })
      .parse(req.body);
    const school = await prisma.school.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!school) return res.status(404).json({ error: "School not found" });
    const r = await issueInvite({ schoolId: school.id, createdById: req.user!.id, actorRole: req.user!.role, data: { ...data, role: "SCHOOL_ADMIN" } });
    if (!r.ok) return res.status(r.code).json({ error: r.message });
    res.status(201).json({ invite: r.invite, token: r.token });
  }),
);

const updateSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  suspendedReason: z.string().trim().max(300).optional(),
  name: z.string().trim().min(3).optional(),
  county: z.string().trim().optional(),
  contactEmail: z.string().trim().email().optional().or(z.literal("")),
  contactPhone: z.string().trim().optional(),
});

platformRouter.patch(
  "/schools/:id",
  asyncHandler(async (req, res) => {
    const data = updateSchema.parse(req.body);
    const found = await prisma.school.findUnique({ where: { id: req.params.id } });
    if (!found) return res.status(404).json({ error: "School not found" });
    const school = await prisma.school.update({
      where: { id: found.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.county !== undefined ? { county: data.county || null } : {}),
        ...(data.contactEmail !== undefined ? { contactEmail: data.contactEmail || null } : {}),
        ...(data.contactPhone !== undefined ? { contactPhone: data.contactPhone || null } : {}),
        ...(data.status !== undefined
          ? { status: data.status, suspendedReason: data.status === "SUSPENDED" ? data.suspendedReason || null : null }
          : {}),
      },
      select: { id: true, name: true, status: true, suspendedReason: true },
    });
    if (data.status && data.status !== found.status) {
      await audit({
        schoolId: school.id,
        userId: req.user!.id,
        action: data.status === "SUSPENDED" ? "school.suspend" : "school.reactivate",
        entity: "School",
        entityId: school.id,
        metadata: { reason: data.suspendedReason ?? null },
      });
    }
    res.json({ school });
  }),
);

/** The people who can run a school, so support can reset one of their passwords. */
platformRouter.get(
  "/schools/:id/admins",
  asyncHandler(async (req, res) => {
    const users = await prisma.user.findMany({
      where: { schoolId: req.params.id, role: { in: ["SCHOOL_ADMIN", "PRINCIPAL"] } },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, active: true, mustChangePassword: true, lastLoginAt: true },
      orderBy: { createdAt: "asc" },
    });
    res.json({ users });
  }),
);

platformRouter.post(
  "/users/:id/reset-password",
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findFirst({ where: { id: req.params.id, schoolId: { not: null }, role: { not: "SUPER_ADMIN" } } });
    if (!user) return res.status(404).json({ error: "User not found" });
    const temporaryPassword = generateTempPassword();
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(temporaryPassword, 10), mustChangePassword: true },
    });
    await audit({ schoolId: user.schoolId, userId: req.user!.id, action: "user.reset_password", entity: "User", entityId: user.id });
    res.json({ email: user.email, temporaryPassword });
  }),
);

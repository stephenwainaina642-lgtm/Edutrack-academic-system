import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { AttemptLimiter } from "../lib/rateLimit.js";
import { config } from "../config.js";
import { asyncHandler } from "../middleware/error.js";
import { signToken } from "../middleware/auth.js";
import { passwordProblem } from "../services/invites.js";
import { normalizeKenyanPhone } from "../services/messaging.js";
import { provisionSchool } from "../services/onboarding.js";
import { disabledForPlan, planById } from "../services/plans.js";
import { SCHOOL_TYPES, makeSchoolCode, type SchoolType } from "../services/schoolDefaults.js";

/**
 * Self-service sign-up for an independent teacher: a personal workspace with one user and a free trial.
 * Modules that cost the platform money or need other people are switched off.
 */
export const teacherSignupRouter = Router();

// Every attempt counts, successful or not, so one address cannot mint trials in a loop.
const limiter = new AttemptLimiter(5, 60 * 60 * 1000);

/** Left off for personal workspaces: they need colleagues, or cost the platform to run. */
export const INDEPENDENT_DISABLED_MODULES = disabledForPlan(planById("teacher_solo")!);

const signupSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: z.string().trim().min(5).max(30),
  password: z.string().min(1).max(72),
  schoolType: z.enum(SCHOOL_TYPES as [SchoolType, ...SchoolType[]]).default("SECONDARY_844"),
  // The name printed at the top of reports. Defaults to the teacher's own name.
  workspaceName: z.string().trim().min(2).max(100).optional(),
  county: z.string().trim().max(60).optional(),
});

const isUniqueViolation = (e: unknown) => (e as { code?: string } | null)?.code === "P2002";

teacherSignupRouter.post(
  "/teacher-signup",
  asyncHandler(async (req, res) => {
    const key = `signup|${req.ip ?? ""}`;
    const wait = limiter.retryAfterSeconds(key);
    if (wait > 0) {
      res.setHeader("Retry-After", String(wait));
      return res.status(429).json({ error: "Too many sign-up attempts from this connection. Please try again later." });
    }
    limiter.fail(key);

    const data = signupSchema.parse(req.body);
    const problem = passwordProblem(data.password);
    if (problem) return res.status(400).json({ error: problem });
    const phone = normalizeKenyanPhone(data.phone);
    if (!phone) return res.status(400).json({ error: "Enter a valid Kenyan mobile number, such as 0712 345 678" });

    const taken = { error: "That email address or phone number is already registered. Try signing in instead." };
    if (await prisma.user.findUnique({ where: { email: data.email }, select: { id: true } })) return res.status(409).json(taken);
    if (await prisma.subscription.findUnique({ where: { phone }, select: { schoolId: true } })) return res.status(409).json(taken);

    let code = "";
    const name = data.workspaceName || `${data.firstName} ${data.lastName}`;
    for (let i = 0; i < 10 && !code; i++) {
      const candidate = makeSchoolCode(name);
      if (!(await prisma.school.findUnique({ where: { code: candidate } }))) code = candidate;
    }
    if (!code) return res.status(500).json({ error: "Could not create your workspace. Please try again." });

    const passwordHash = await bcrypt.hash(data.password, 10);
    const trialEndsAt = new Date(Date.now() + config.billing.trialDays * 24 * 60 * 60 * 1000);
    try {
      const { school, admin } = await prisma.$transaction(
        async (tx) => {
          const made = await provisionSchool(tx, {
            name,
            code,
            county: data.county,
            schoolType: data.schoolType,
            contactEmail: data.email,
            contactPhone: phone,
            year: new Date().getFullYear(),
            admin: { firstName: data.firstName, lastName: data.lastName, email: data.email, passwordHash },
          });
          await tx.school.update({
            where: { id: made.school.id },
            data: { accountType: "INDEPENDENT_TEACHER", plan: "teacher_solo", disabledModules: INDEPENDENT_DISABLED_MODULES },
          });
          // They chose this password themselves just now, so there is nothing to change on first sign-in.
          await tx.user.update({ where: { id: made.admin!.id }, data: { mustChangePassword: false, lastLoginAt: new Date() } });
          await tx.subscription.create({ data: { schoolId: made.school.id, trialEndsAt, phone } });
          return made;
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
      await audit({ schoolId: school.id, userId: admin!.id, action: "teacher.signup", entity: "School", entityId: school.id });
      const token = signToken({ id: admin!.id, role: "SCHOOL_ADMIN", schoolId: school.id }, passwordHash);
      res.status(201).json({ token, trialEndsAt });
    } catch (e) {
      if (isUniqueViolation(e)) return res.status(409).json(taken);
      throw e;
    }
  }),
);

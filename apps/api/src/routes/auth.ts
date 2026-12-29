import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { AttemptLimiter } from "../lib/rateLimit.js";
import { asyncHandler } from "../middleware/error.js";
import { authenticateAllowingPasswordChange, signToken } from "../middleware/auth.js";

export const authRouter = Router();

const loginSchema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) });
const limiter = new AttemptLimiter(10, 15 * 60 * 1000);
// One address trying many emails (password spraying) hits this instead. Roomier, because a school's
// whole staff can share one public address.
const ipLimiter = new AttemptLimiter(60, 15 * 60 * 1000);
// Compared against when the email is unknown or the account is off, so those answer as slowly as a wrong password.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password-for-timing-only", 10);

const userSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  role: true,
  schoolId: true,
  mustChangePassword: true,
  school: { select: { name: true, curriculum: true, schoolType: true, disabledModules: true, accountType: true } },
} as const;

authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const ip = req.ip ?? "";
    const key = `${ip}|${email.toLowerCase()}`;
    const ipKey = `ip|${ip}`;
    const wait = Math.max(limiter.retryAfterSeconds(key), ipLimiter.retryAfterSeconds(ipKey));
    if (wait > 0) {
      res.setHeader("Retry-After", String(wait));
      return res.status(429).json({ error: `Too many failed sign-in attempts. Try again in ${Math.ceil(wait / 60)} minute(s).` });
    }

    // Count the attempt now, before any await, so a burst of parallel guesses cannot all slip under the cap.
    // It is taken back below when the sign-in works.
    limiter.fail(key);
    ipLimiter.fail(ipKey);

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      include: { school: { select: { name: true, curriculum: true, schoolType: true, status: true, disabledModules: true, accountType: true } } },
    });
    const passwordOk = await bcrypt.compare(password, user && user.active ? user.passwordHash : DUMMY_HASH);
    const valid = Boolean(user && user.active && passwordOk);
    if (!user || !valid) {
      await audit({ action: "auth.login_failed", entity: "User", metadata: { email } });
      return res.status(401).json({ error: "Invalid email or password" });
    }
    if (user.school?.status === "SUSPENDED") {
      limiter.reset(key);
      ipLimiter.forgive(ipKey);
      return res.status(403).json({
        error: "This school's EduTrack account is suspended. Please contact EduTrack support.",
        code: "SCHOOL_SUSPENDED",
      });
    }
    limiter.reset(key);
    ipLimiter.forgive(ipKey);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await audit({ schoolId: user.schoolId, userId: user.id, action: "auth.login", entity: "User", entityId: user.id });
    const token = signToken({ id: user.id, role: user.role, schoolId: user.schoolId }, user.passwordHash);
    res.json({
      token,
      user: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
        schoolId: user.schoolId,
        mustChangePassword: user.mustChangePassword,
        school: user.school
          ? { name: user.school.name, curriculum: user.school.curriculum, schoolType: user.school.schoolType, disabledModules: user.school.disabledModules, accountType: user.school.accountType }
          : null,
      },
    });
  }),
);

authRouter.get(
  "/me",
  authenticateAllowingPasswordChange,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: userSelect });
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ user });
  }),
);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .min(8, "Use at least 8 characters")
    .max(72, "Use at most 72 characters")
    .regex(/[A-Za-z]/, "Include at least one letter")
    .regex(/[0-9]/, "Include at least one number"),
});

authRouter.post(
  "/change-password",
  authenticateAllowingPasswordChange,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return res.status(400).json({ error: "Your current password is not correct" });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ error: "Choose a password different from the current one" });
    }
    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } });
    await audit({ schoolId: user.schoolId, userId: user.id, action: "auth.password_changed", entity: "User", entityId: user.id });
    // Every older sign-in stopped working with the old password, so hand back a fresh one for this device.
    res.json({ ok: true, token: signToken({ id: user.id, role: user.role, schoolId: user.schoolId }, passwordHash) });
  }),
);

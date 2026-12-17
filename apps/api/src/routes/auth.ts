import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { authenticate, signToken } from "../middleware/auth.js";

export const authRouter = Router();

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    const valid = user && user.active && (await bcrypt.compare(password, user.passwordHash));
    if (!user || !valid) {
      await audit({ action: "auth.login_failed", entity: "User", metadata: { email } });
      return res.status(401).json({ error: "Invalid email or password" });
    }
    await audit({ schoolId: user.schoolId, userId: user.id, action: "auth.login", entity: "User", entityId: user.id });
    const token = signToken({ id: user.id, role: user.role, schoolId: user.schoolId });
    res.json({
      token,
      user: {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        role: user.role,
        schoolId: user.schoolId,
      },
    });
  }),
);

authRouter.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, firstName: true, lastName: true, email: true, role: true, schoolId: true },
    });
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ user });
  }),
);

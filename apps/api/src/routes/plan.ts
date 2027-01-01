import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../middleware/error.js";
import { audienceOf, planSummary } from "../services/plans.js";

/** What the caller's own school or workspace has and lacks. Read-only: plans are changed by the platform team. */
export const planRouter = Router();

planRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = req.user!.schoolId;
    if (!schoolId) return res.status(400).json({ error: "This account is not attached to a school" });
    const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { plan: true, disabledModules: true, accountType: true } });
    if (!school) return res.status(404).json({ error: "School not found" });
    res.json({ ...planSummary(school.plan, school.disabledModules), audience: audienceOf(school.accountType) });
  }),
);

import type { NextFunction, Request, Response } from "express";
import { moduleForPath } from "../services/modules.js";
import { planById } from "../services/plans.js";

/**
 * Blocks calls to optional modules the platform has switched off for the caller's school.
 * Runs after authenticate, which loads the school's switched-off list with the account check.
 */
export function moduleGate(req: Request, res: Response, next: NextFunction) {
  const off = req.disabledModules;
  if (!off || off.length === 0) return next();
  const mod = moduleForPath(req.originalUrl);
  if (mod && off.includes(mod.id)) {
    const plan = planById(req.schoolPlan);
    return res.status(403).json({
      error: plan
        ? `${mod.label} is not included in your ${plan.label} plan. Contact EduTrack to upgrade.`
        : `${mod.label} is not part of your plan. Contact EduTrack to add it.`,
      code: "MODULE_DISABLED",
      module: mod.id,
    });
  }
  next();
}

import type { NextFunction, Request, Response } from "express";
import { blocksRequest } from "../services/billing.js";

/**
 * After the free trial and any paid time run out, an independent teacher's workspace turns
 * read-only: everything can still be opened and exported, nothing can be added or changed.
 * The billing pages stay open so they can pay.
 */
export function subscriptionGate(req: Request, res: Response, next: NextFunction) {
  if (req.accountType !== "INDEPENDENT_TEACHER" || !req.subscriptionState) return next();
  if (!blocksRequest(req.method, req.subscriptionState)) return next();
  if (req.originalUrl.toLowerCase().startsWith("/api/billing")) return next();
  res.status(402).json({
    error: "Your free trial or subscription has ended. You can still view and download your records. Subscribe to add or change them.",
    code: "SUBSCRIPTION_EXPIRED",
  });
}

/** Blocks routes that make no sense in a one-person workspace, such as inviting colleagues. */
export function schoolsOnly(req: Request, res: Response, next: NextFunction) {
  if (req.accountType === "INDEPENDENT_TEACHER") {
    return res.status(403).json({ error: "An independent teacher account is for one person, so staff cannot be added to it." });
  }
  next();
}

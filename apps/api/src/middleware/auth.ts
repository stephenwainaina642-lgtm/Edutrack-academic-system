import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { subscriptionState } from "../services/billing.js";
import { passwordVersion, tokenMatchesPassword } from "../services/session.js";
import { prisma } from "../lib/prisma.js";

export type Role =
  | "SUPER_ADMIN"
  | "SCHOOL_ADMIN"
  | "PRINCIPAL"
  | "DEPUTY_PRINCIPAL"
  | "DIRECTOR_OF_STUDIES"
  | "HOD"
  | "EXAM_OFFICER"
  | "REGISTRAR"
  | "BURSAR"
  | "TEACHER";

export interface AuthUser {
  id: string;
  role: Role;
  schoolId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      /** Optional modules switched off for the caller's school. */
      disabledModules?: string[];
      /** The plan the platform gave the caller's school, when one was chosen. */
      schoolPlan?: string | null;
      /** SCHOOL, or INDEPENDENT_TEACHER for a personal workspace. */
      accountType?: string;
      /** For independent teachers: where the free trial or paid time stands. */
      subscriptionState?: "TRIAL" | "ACTIVE" | "EXPIRED";
    }
  }
}

/** The token also carries a fingerprint of the password, so changing or resetting it ends older sign-ins. */
export function signToken(user: AuthUser, passwordHash: string): string {
  return jwt.sign({ ...user, pv: passwordVersion(passwordHash) }, config.jwtSecret, { algorithm: "HS256", expiresIn: config.jwtExpiresIn } as jwt.SignOptions);
}

/**
 * Checks the token and then the account itself on every request, so deactivating a user or
 * suspending a school takes effect immediately instead of when the token expires. Role and
 * school come from the database, not the token.
 */
async function verify(req: Request, res: Response, next: NextFunction, allowPasswordChange: boolean) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required" });
  }
  let tokenUserId: string;
  let passwordClaim: unknown;
  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret, { algorithms: ["HS256"] }) as AuthUser & { pv?: unknown };
    tokenUserId = payload.id;
    passwordClaim = payload.pv;
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }

  const user = await prisma.user.findUnique({
    where: { id: tokenUserId },
    select: {
      id: true,
      role: true,
      schoolId: true,
      active: true,
      mustChangePassword: true,
      passwordHash: true,
      school: {
        select: { status: true, disabledModules: true, plan: true, accountType: true, subscription: { select: { trialEndsAt: true, paidUntil: true } } },
      },
    },
  });
  if (!user || !user.active) {
    return res.status(401).json({ error: "This account is no longer active", code: "ACCOUNT_INACTIVE" });
  }
  // The password changed after this token was issued, or the token is from before fingerprints existed.
  if (!tokenMatchesPassword(passwordClaim, user.passwordHash)) {
    return res.status(401).json({ error: "Your session has ended. Please sign in again.", code: "SESSION_ENDED" });
  }
  if (user.school?.status === "SUSPENDED") {
    return res.status(403).json({
      error: "This school's EduTrack account is suspended. Please contact EduTrack support.",
      code: "SCHOOL_SUSPENDED",
    });
  }
  if (user.mustChangePassword && !allowPasswordChange) {
    return res.status(403).json({
      error: "Please choose a new password before continuing.",
      code: "PASSWORD_CHANGE_REQUIRED",
    });
  }
  req.user = { id: user.id, role: user.role, schoolId: user.schoolId };
  req.disabledModules = user.school?.disabledModules ?? [];
  req.schoolPlan = user.school?.plan ?? null;
  req.accountType = user.school?.accountType ?? "SCHOOL";
  if (req.accountType === "INDEPENDENT_TEACHER") {
    // A personal workspace with no subscription record is treated as expired, never as free.
    req.subscriptionState = user.school?.subscription ? subscriptionState(user.school.subscription).state : "EXPIRED";
  }
  next();
}

export function authenticate(req: Request, res: Response, next: NextFunction) {
  verify(req, res, next, false).catch(next);
}

/** For the few routes a user with a temporary password may still call (who am I, change password). */
export function authenticateAllowingPasswordChange(req: Request, res: Response, next: NextFunction) {
  verify(req, res, next, true).catch(next);
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: "Authentication required" });
    if (req.user.role === "SUPER_ADMIN" || roles.includes(req.user.role)) return next();
    res.status(403).json({ error: "You do not have permission to do this" });
  };
}

/** Returns the caller's school id or responds 400 for users not bound to a school. */
export function schoolOf(req: Request, res: Response): string | null {
  const id = req.user?.schoolId ?? null;
  if (!id) res.status(400).json({ error: "This account is not attached to a school" });
  return id;
}

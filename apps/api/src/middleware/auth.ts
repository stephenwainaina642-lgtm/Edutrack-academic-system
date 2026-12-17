import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";

export type Role = "SUPER_ADMIN" | "SCHOOL_ADMIN" | "PRINCIPAL" | "HOD" | "EXAM_OFFICER" | "TEACHER";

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
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(user, config.jwtSecret, { expiresIn: config.jwtExpiresIn } as jwt.SignOptions);
}

export function authenticate(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required" });
  }
  try {
    const payload = jwt.verify(header.slice(7), config.jwtSecret) as AuthUser;
    req.user = { id: payload.id, role: payload.role, schoolId: payload.schoolId };
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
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

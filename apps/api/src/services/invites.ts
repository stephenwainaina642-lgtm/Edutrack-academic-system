import { createHash, randomBytes } from "node:crypto";
import type { Role } from "../middleware/auth.js";

export const INVITE_TTL_DAYS = 7;

/** Every role a school can hand out. The platform administrator is never invited. */
export const INVITABLE_ROLES: Exclude<Role, "SUPER_ADMIN">[] = [
  "SCHOOL_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DIRECTOR_OF_STUDIES",
  "HOD",
  "EXAM_OFFICER",
  "REGISTRAR",
  "TEACHER",
];

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A long random secret for the link, plus the hash that is stored in its place. */
export function newInviteToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export type InviteStatus = "PENDING" | "USED" | "REVOKED" | "EXPIRED";

export function inviteStatus(
  invite: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now = new Date(),
): InviteStatus {
  if (invite.usedAt) return "USED";
  if (invite.revokedAt) return "REVOKED";
  if (invite.expiresAt.getTime() <= now.getTime()) return "EXPIRED";
  return "PENDING";
}

export function expiryFrom(now = new Date()): Date {
  return new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/** Same rule as changing a password, so a person never gets a weaker password through a link. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Use at least 8 characters";
  if (!/[A-Za-z]/.test(password)) return "Include at least one letter";
  if (!/[0-9]/.test(password)) return "Include at least one number";
  return null;
}

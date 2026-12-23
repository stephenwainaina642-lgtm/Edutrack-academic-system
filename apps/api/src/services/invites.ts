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
  "BURSAR",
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

const norm = (t: string) => t.toLowerCase().replace(/[^a-z]+/g, " ").trim();

const ROLE_ALIASES: Record<string, Exclude<Role, "SUPER_ADMIN">> = {
  teacher: "TEACHER",
  "class teacher": "TEACHER",
  tutor: "TEACHER",
  hod: "HOD",
  "head of department": "HOD",
  "head of dept": "HOD",
  "exam officer": "EXAM_OFFICER",
  "examination officer": "EXAM_OFFICER",
  "exams officer": "EXAM_OFFICER",
  registrar: "REGISTRAR",
  admissions: "REGISTRAR",
  bursar: "BURSAR",
  accountant: "BURSAR",
  "accounts clerk": "BURSAR",
  "accounts officer": "BURSAR",
  "finance officer": "BURSAR",
  accounts: "BURSAR",
  finance: "BURSAR",
  "director of studies": "DIRECTOR_OF_STUDIES",
  dos: "DIRECTOR_OF_STUDIES",
  "deputy principal": "DEPUTY_PRINCIPAL",
  "deputy head": "DEPUTY_PRINCIPAL",
  "deputy headteacher": "DEPUTY_PRINCIPAL",
  "deputy head teacher": "DEPUTY_PRINCIPAL",
  deputy: "DEPUTY_PRINCIPAL",
  principal: "PRINCIPAL",
  headteacher: "PRINCIPAL",
  "head teacher": "PRINCIPAL",
  "head master": "PRINCIPAL",
  headmaster: "PRINCIPAL",
  "head mistress": "PRINCIPAL",
  headmistress: "PRINCIPAL",
  "school admin": "SCHOOL_ADMIN",
  "school administrator": "SCHOOL_ADMIN",
  administrator: "SCHOOL_ADMIN",
  admin: "SCHOOL_ADMIN",
};

/**
 * Turns what a person typed in a spreadsheet ("Teacher", "head of department", "HOD", "TEACHER") into a role.
 * An empty cell means a teacher, the usual case. Anything unrecognised returns null so the row is reported, not guessed.
 */
export function roleFromLabel(text: string | null | undefined): Exclude<Role, "SUPER_ADMIN"> | null {
  const t = norm(text ?? "");
  if (t === "") return "TEACHER";
  const direct = INVITABLE_ROLES.find((r) => norm(r) === t);
  return direct ?? ROLE_ALIASES[t] ?? null;
}

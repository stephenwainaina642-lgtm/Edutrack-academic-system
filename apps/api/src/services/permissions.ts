import type { Role } from "../middleware/auth.js";

/**
 * Who may do what, in one place. Routes name a group here instead of listing roles, so adding a
 * role means deciding its groups once rather than hunting through every route.
 *
 * - LEADERSHIP: runs the school. Sees everything, reviews reports, writes the headteacher's remark.
 * - ACADEMIC_OFFICE: runs examinations, publishes results, messages guardians.
 * - LEARNER_ADMIN: admits and edits learners.
 * - MARK_ENTRY: may type marks (a teacher still only for the classes and subjects assigned to them).
 * - RESULT_VIEWERS: may look at results and analysis.
 * - REPORT_AUTHORS / REPORT_REVIEWERS: the teacher-to-principal reporting workflow.
 */
export const LEADERSHIP: Role[] = ["SCHOOL_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"];
export const ACADEMIC_OFFICE: Role[] = [...LEADERSHIP, "DIRECTOR_OF_STUDIES", "EXAM_OFFICER"];
export const LEARNER_ADMIN: Role[] = [...LEADERSHIP, "REGISTRAR", "EXAM_OFFICER"];
export const MARK_ENTRY: Role[] = [...ACADEMIC_OFFICE, "HOD", "TEACHER"];
export const RESULT_VIEWERS: Role[] = [...ACADEMIC_OFFICE, "HOD", "TEACHER"];
export const REPORT_AUTHORS: Role[] = ["TEACHER", "HOD", "EXAM_OFFICER", "DIRECTOR_OF_STUDIES", "REGISTRAR"];
export const REPORT_REVIEWERS: Role[] = [...LEADERSHIP, "DIRECTOR_OF_STUDIES"];

/** Who keeps schemes of work and lesson plans. Teachers see and change only their own; reviewers read everyone's. */
export const TEACHING_DOCS: Role[] = [...LEADERSHIP, "DIRECTOR_OF_STUDIES", "HOD", "TEACHER"];

/**
 * Who handles school fees: leadership, the registrar and the bursar. Taking payments and reading balances is open to all of them.
 * Waivers and voiding a receipt stay with leadership, so whoever takes cash cannot cancel their own receipt.
 */
export const FEE_OFFICE: Role[] = [...LEADERSHIP, "REGISTRAR", "BURSAR"];

/** Who may set the fee structure (what is charged to whom). The bursar drafts it day to day. */
export const FEE_STRUCTURE: Role[] = [...LEADERSHIP, "BURSAR"];

/** Who runs boarding: leadership and the registrar. Approving an exeat stays with leadership. */
export const BOARDING_OFFICE: Role[] = [...LEADERSHIP, "REGISTRAR"];

/** Roles that can create other administrator accounts. A deputy cannot promote anyone to their own level or above. */
export const ACCOUNT_OWNERS: Role[] = ["SCHOOL_ADMIN", "PRINCIPAL"];
export const PRIVILEGED_ROLES: Role[] = ["SCHOOL_ADMIN", "PRINCIPAL"];

/** Users whose view is limited to the classes and subjects assigned to them. */
export function isAssignmentScoped(role: Role): boolean {
  return role === "TEACHER";
}

export function canCreateRole(creator: Role, target: Role): boolean {
  if (creator === "SUPER_ADMIN") return true;
  if (PRIVILEGED_ROLES.includes(target)) return ACCOUNT_OWNERS.includes(creator);
  return true;
}

/**
 * Whether the actor may change an existing account (reset its password, deactivate it).
 * Without this a deputy could reset the principal's password and sign in as them.
 */
export function canManageAccount(actor: Role, targetRole: Role): boolean {
  if (actor === "SUPER_ADMIN") return true;
  if (PRIVILEGED_ROLES.includes(targetRole)) return ACCOUNT_OWNERS.includes(actor);
  return true;
}

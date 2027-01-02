import type { Role } from "./auth";

/**
 * Who sees which screens. This only decides what the menu and routes show; the server makes the
 * same decisions again for every request, so hiding a link is never the only protection.
 * Keep these groups in step with apps/api/src/services/permissions.ts.
 */
export const LEADERSHIP: Role[] = ["SCHOOL_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"];
export const ACADEMIC_OFFICE: Role[] = [...LEADERSHIP, "DIRECTOR_OF_STUDIES", "EXAM_OFFICER"];
export const LEARNER_ADMIN: Role[] = [...LEADERSHIP, "REGISTRAR", "EXAM_OFFICER"];
export const MARK_ENTRY: Role[] = [...ACADEMIC_OFFICE, "HOD", "TEACHER"];
export const RESULT_VIEWERS: Role[] = [...ACADEMIC_OFFICE, "HOD", "TEACHER"];
/** Who handles school fees. Waivers and voiding a receipt stay with leadership. */
export const FEE_OFFICE: Role[] = [...LEADERSHIP, "REGISTRAR", "BURSAR"];
/** Who may set the fee structure. */
export const FEE_STRUCTURE: Role[] = [...LEADERSHIP, "BURSAR"];
/** Who writes or reviews reports to the principal. */
export const REPORT_USERS: Role[] = [...LEADERSHIP, "DIRECTOR_OF_STUDIES", "HOD", "TEACHER", "EXAM_OFFICER", "REGISTRAR"];
/** Who runs boarding. Approving an exeat stays with leadership. */
export const BOARDING_OFFICE: Role[] = [...LEADERSHIP, "REGISTRAR"];
/** Class teachers and leadership keep attendance and comments. */
export const RECORD_KEEPERS: Role[] = [...LEADERSHIP, "DIRECTOR_OF_STUDIES", "HOD", "TEACHER"];
export const TEACHING_DOCS: Role[] = [...LEADERSHIP, "DIRECTOR_OF_STUDIES", "HOD", "TEACHER"];

export function allowed(role: Role | undefined, group: Role[]): boolean {
  return !!role && (role === "SUPER_ADMIN" || group.includes(role));
}

/** What each role can see, in plain words, shown when inviting someone so the choice is clear. */
export const ROLE_ACCESS: Record<string, string> = {
  SCHOOL_ADMIN: "Everything in the school: setup, staff, classes, learners, exams, results and promotion.",
  PRINCIPAL: "Everything in the school, and the headteacher's remark on report forms.",
  DEPUTY_PRINCIPAL: "Runs the school day to day. Cannot create administrator or principal accounts.",
  DIRECTOR_OF_STUDIES: "Examinations, marks, results, analysis, and reviewing teachers' reports.",
  EXAM_OFFICER: "Creates and publishes examinations, enters marks and manages learners.",
  REGISTRAR: "Learner records and imports only.",
  BURSAR: "School fees: payments and receipts, balances and statements, and the fee structure. Cannot waive fees or cancel a receipt.",
  HOD: "Sees marks, results and analysis, and writes reports to the principal.",
  TEACHER: "Marks and results for the classes and learning areas assigned to them, and the classes they teach as class teacher.",
};

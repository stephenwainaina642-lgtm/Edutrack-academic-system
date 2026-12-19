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
/** Class teachers and leadership keep attendance and comments. */
export const RECORD_KEEPERS: Role[] = [...LEADERSHIP, "DIRECTOR_OF_STUDIES", "HOD", "TEACHER"];

export function allowed(role: Role | undefined, group: Role[]): boolean {
  return !!role && (role === "SUPER_ADMIN" || group.includes(role));
}

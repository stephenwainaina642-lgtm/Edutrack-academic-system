import type { User } from "./auth";

/** Optional modules the platform can switch off for a school. Mirrors the list on the server. */
export type ModuleId = "analysis" | "report_cards" | "term_reports" | "records" | "teacher_reports" | "guardian_messages" | "promotion" | "assistant" | "timetable" | "lesson_plans" | "fees" | "boarding";

/** True unless the platform administrator has switched the module off for this user's school. */
export function moduleOn(user: User | null | undefined, id: ModuleId): boolean {
  return !user?.school?.disabledModules?.includes(id);
}

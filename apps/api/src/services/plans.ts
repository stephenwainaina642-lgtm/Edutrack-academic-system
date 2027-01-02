import { MODULES, MODULE_IDS } from "./modules.js";

/**
 * The plans EduTrack offers. A plan is a fixed bundle of the optional modules. Learners, examinations,
 * marks entry, results, staff and setup are core and come with every plan.
 * Prices are not kept here: schools are priced by the platform team, and independent teachers pay the
 * per-term price set in the server settings.
 */
export type PlanAudience = "SCHOOL" | "TEACHER";

export interface PlanDef {
  id: string;
  label: string;
  audience: PlanAudience;
  tagline: string;
  /** Ids of the optional modules the plan includes. */
  modules: string[];
}

export const PLANS: PlanDef[] = [
  {
    id: "school_starter",
    label: "Starter",
    audience: "SCHOOL",
    tagline: "Enter marks, publish results and print report cards.",
    modules: ["report_cards", "records", "promotion"],
  },
  {
    id: "school_standard",
    label: "Standard",
    audience: "SCHOOL",
    tagline: "Adds analysis, term reports, teacher reports, the timetable, lesson plans and results to guardians.",
    modules: ["report_cards", "records", "promotion", "analysis", "term_reports", "teacher_reports", "timetable", "guardian_messages", "lesson_plans"],
  },
  {
    id: "school_premium",
    label: "Premium",
    audience: "SCHOOL",
    tagline: "Everything: fees, boarding and the school assistant as well.",
    modules: MODULE_IDS,
  },
  {
    id: "teacher_solo",
    label: "Solo",
    audience: "TEACHER",
    tagline: "Your own classes and learners: marks, analysis, term reports, report cards and lesson plans.",
    modules: ["analysis", "report_cards", "term_reports", "records", "promotion", "lesson_plans"],
  },
  {
    id: "teacher_pro",
    label: "Pro",
    audience: "TEACHER",
    tagline: "Adds the assistant and results sent to guardians.",
    modules: ["analysis", "report_cards", "term_reports", "records", "promotion", "lesson_plans", "assistant", "guardian_messages"],
  },
];

export function planById(id: string | null | undefined): PlanDef | null {
  return PLANS.find((p) => p.id === id) ?? null;
}

export function plansFor(audience: PlanAudience): PlanDef[] {
  return PLANS.filter((p) => p.audience === audience);
}

/** A personal workspace is offered teacher plans, a school is offered school plans. */
export function audienceOf(accountType: string | null | undefined): PlanAudience {
  return accountType === "INDEPENDENT_TEACHER" ? "TEACHER" : "SCHOOL";
}

/** The switched-off list that makes an account match a plan. */
export function disabledForPlan(plan: PlanDef): string[] {
  return MODULE_IDS.filter((id) => !plan.modules.includes(id));
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** True when modules were switched by hand after the plan was chosen. */
export function isCustomised(plan: PlanDef | null, disabled: readonly string[]): boolean {
  return plan ? !sameSet(disabledForPlan(plan), disabled) : false;
}

export interface ModuleLine {
  id: string;
  label: string;
  description: string;
}

export interface PlanSummary {
  plan: { id: string; label: string; audience: PlanAudience; tagline: string } | null;
  customised: boolean;
  included: ModuleLine[];
  locked: ModuleLine[];
}

/** What an account has and lacks. The lists come from the modules actually switched on, never from the plan name. */
export function planSummary(planId: string | null | undefined, disabled: readonly string[]): PlanSummary {
  const plan = planById(planId);
  const line = ({ id, label, description }: (typeof MODULES)[number]): ModuleLine => ({ id, label, description });
  return {
    plan: plan ? { id: plan.id, label: plan.label, audience: plan.audience, tagline: plan.tagline } : null,
    customised: isCustomised(plan, disabled),
    included: MODULES.filter((m) => !disabled.includes(m.id)).map(line),
    locked: MODULES.filter((m) => disabled.includes(m.id)).map(line),
  };
}

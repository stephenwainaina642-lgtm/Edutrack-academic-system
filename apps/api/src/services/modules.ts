/**
 * Optional modules the platform administrator can switch on or off for each school.
 * Everything not listed here (learners, examinations, marks entry, results, staff and setup)
 * is the core product and is always available.
 */
export interface ModuleDef {
  id: string;
  label: string;
  description: string;
  /** API paths that belong to the module. */
  paths: RegExp[];
}

export const MODULES: ModuleDef[] = [
  {
    id: "analysis",
    label: "Analysis and insights",
    description: "Class analysis, girls and boys comparison, trends, learners needing support and the Excel export.",
    paths: [/^\/api\/forms\/class-analysis(\/|$|\?)/, /^\/api\/analytics(\/|$|\?)/],
  },
  {
    id: "report_cards",
    label: "Report cards and report forms",
    description: "Printable KCSE report cards and CBC report forms, one learner or a whole class.",
    paths: [/^\/api\/exams\/[^/]+\/report-cards(\/|$|\?)/, /^\/api\/forms\/report-forms(\/|$|\?)/],
  },
  {
    id: "term_reports",
    label: "Term reports",
    description: "Combine several examinations into one weighted term result.",
    paths: [/^\/api\/exams\/term-report(\/|$|\?)/],
  },
  {
    id: "records",
    label: "Attendance and remarks",
    description: "Days present, class teacher and head teacher remarks that print on report cards.",
    paths: [/^\/api\/forms\/records(\/|$|\?)/],
  },
  {
    id: "teacher_reports",
    label: "Teacher reports",
    description: "Reports from teachers to school leadership, with review and approval.",
    paths: [/^\/api\/reports(\/|$|\?)/],
  },
  {
    id: "guardian_messages",
    label: "Guardian messages",
    description: "Send published results to guardians by SMS or email.",
    paths: [/^\/api\/messages(\/|$|\?)/],
  },
  {
    id: "assistant",
    label: "AI assistant",
    description: "Ask questions about the school's own results in plain language and get insights and recommendations. Read-only.",
    paths: [/^\/api\/assistant(\/|$|\?)/],
  },
  {
    id: "timetable",
    label: "Timetable",
    description: "Lesson periods, a weekly timetable for every class and teacher, clash prevention and automatic filling.",
    paths: [/^\/api\/timetable(\/|$|\?)/],
  },
  {
    id: "lesson_plans",
    label: "Schemes and lesson plans",
    description: "Schemes of work for the term and written lesson plans for each class and learning area, with a printable copy.",
    paths: [/^\/api\/teaching(\/|$|\?)/],
  },
  {
    id: "fees",
    label: "School fees",
    description: "Fee structure per term, payments with numbered receipts, balances and arrears, waivers, statements and a defaulters list.",
    paths: [/^\/api\/fees(\/|$|\?)/],
  },
  {
    id: "boarding",
    label: "Boarding",
    description: "Dormitories and beds, placing boarders with boys and girls kept apart, and exeat requests with approval and overdue returns.",
    paths: [/^\/api\/boarding(\/|$|\?)/],
  },
  {
    id: "promotion",
    label: "Year-end promotion",
    description: "Move learners to the next class at the end of the year.",
    paths: [/^\/api\/setup\/promotion(\/|$|\?)/],
  },
];

export const MODULE_IDS = MODULES.map((m) => m.id);

export function moduleForPath(path: string): ModuleDef | null {
  // Express routes are case-insensitive, so "/API/Fees" reaches the fees router; match the same way.
  const p = path.toLowerCase();
  return MODULES.find((m) => m.paths.some((re) => re.test(p))) ?? null;
}

/** Keeps only known module ids, once each. */
export function cleanDisabled(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id) => MODULE_IDS.includes(id)))];
}

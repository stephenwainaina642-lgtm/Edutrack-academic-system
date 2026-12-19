import type { LevelPhase, SchoolType } from "./types";

export const SCHOOL_TYPE_OPTIONS: { value: SchoolType; label: string; hint: string }[] = [
  { value: "PRIMARY", label: "Primary school", hint: "PP1 to Grade 6, CBC" },
  { value: "JUNIOR", label: "Junior school", hint: "Grade 7 to 9, CBC" },
  { value: "BASIC_EDUCATION", label: "Basic education", hint: "PP1 to Grade 9, CBC" },
  { value: "SECONDARY_844", label: "Secondary school (8-4-4)", hint: "Form 1 to 4, KCSE" },
];

export const schoolTypeLabel = (t: SchoolType | undefined | null): string =>
  SCHOOL_TYPE_OPTIONS.find((o) => o.value === t)?.label ?? "School";

export const PHASE_LABEL: Record<LevelPhase, string> = {
  PRE_PRIMARY: "Pre-primary",
  LOWER_PRIMARY: "Lower primary",
  UPPER_PRIMARY: "Upper primary",
  JUNIOR_SCHOOL: "Junior school",
  SECONDARY_844: "Secondary (8-4-4)",
};

/** True for schools reported in performance levels (EE, ME, AE, BE) rather than KCSE grades. */
export const isCbc = (t: SchoolType | undefined | null): boolean => t === "PRIMARY" || t === "JUNIOR" || t === "BASIC_EDUCATION";

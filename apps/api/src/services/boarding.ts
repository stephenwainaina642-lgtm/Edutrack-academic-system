/** Boarding rules that need no database. */

export type DormGender = "BOYS" | "GIRLS" | "MIXED";
export type ExeatStatus = "PENDING" | "APPROVED" | "REJECTED" | "OUT" | "RETURNED" | "CANCELLED";
export type ExeatAction = "approve" | "reject" | "cancel" | "out" | "returned";

export const DORM_GENDERS: DormGender[] = ["BOYS", "GIRLS", "MIXED"];

/** Why a learner cannot be placed in a dormitory, or null when they can. */
export function placementProblem(args: {
  dorm: { name: string; gender: string; capacity: number; active: boolean };
  /** Learners sleeping there now, not counting the learner being placed. */
  occupied: number;
  learner: { gender: string | null; residence: string | null };
}): string | null {
  const { dorm, learner } = args;
  if (!dorm.active) return `${dorm.name} is closed.`;
  if (learner.residence !== "BOARDING") return "Only boarders can be placed in a dormitory. Change the learner's residence to Boarding first.";
  if (dorm.gender !== "MIXED") {
    if (!learner.gender) return "Record the learner's gender first, so they can be placed in a boys' or girls' dormitory.";
    const want = learner.gender === "F" ? "GIRLS" : "BOYS";
    if (dorm.gender !== want) return `${dorm.name} is a ${dorm.gender === "BOYS" ? "boys'" : "girls'"} dormitory.`;
  }
  if (args.occupied >= dorm.capacity) return `${dorm.name} is full (${dorm.capacity} beds).`;
  return null;
}

/** Why the leave and return times are not acceptable, or null. */
export function exeatProblem(args: { leaveAt: Date; returnBy: Date; now?: Date }): string | null {
  const now = args.now ?? new Date();
  if (Number.isNaN(args.leaveAt.getTime()) || Number.isNaN(args.returnBy.getTime())) return "Enter valid dates and times.";
  if (args.returnBy.getTime() <= args.leaveAt.getTime()) return "The return time must be after the leaving time.";
  if (args.returnBy.getTime() - args.leaveAt.getTime() > 30 * 86_400_000) return "An exeat cannot be longer than 30 days.";
  if (args.returnBy.getTime() < now.getTime()) return "The return time has already passed.";
  return null;
}

const TRANSITIONS: Record<ExeatStatus, Partial<Record<ExeatAction, ExeatStatus>>> = {
  PENDING: { approve: "APPROVED", reject: "REJECTED", cancel: "CANCELLED" },
  APPROVED: { out: "OUT", cancel: "CANCELLED" },
  OUT: { returned: "RETURNED" },
  REJECTED: {},
  RETURNED: {},
  CANCELLED: {},
};

/** The status an action leads to, or null when it is not allowed from the current status. */
export function nextExeatStatus(current: ExeatStatus, action: ExeatAction): ExeatStatus | null {
  return TRANSITIONS[current][action] ?? null;
}

/** Approving or rejecting is a decision for school leadership; the rest is gate and registry work. */
export function needsLeadership(action: ExeatAction): boolean {
  return action === "approve" || action === "reject";
}

export function isOverdue(e: { status: string; returnBy: Date }, now: Date = new Date()): boolean {
  return e.status === "OUT" && e.returnBy.getTime() < now.getTime();
}

/** Plain wording for the action buttons' results. */
export const EXEAT_LABEL: Record<ExeatStatus, string> = {
  PENDING: "Waiting for approval",
  APPROVED: "Approved",
  REJECTED: "Declined",
  OUT: "Out of school",
  RETURNED: "Returned",
  CANCELLED: "Cancelled",
};

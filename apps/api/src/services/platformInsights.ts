/** Plain helpers behind the platform dashboard, kept free of database calls so they can be tested. */

export interface SchoolSnapshot {
  id: string;
  name: string;
  status: "ACTIVE" | "SUSPENDED";
  createdAt: Date;
  students: number;
  lastLoginAt: Date | null;
}

export interface AttentionItem {
  schoolId: string;
  name: string;
  reason: string;
  /** Lower comes first. */
  priority: number;
}

const DAY = 24 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const daysBetween = (a: Date, b: Date) => Math.floor((a.getTime() - b.getTime()) / DAY);

/** Schools that need a look: suspended, never used, empty or gone quiet. One reason per school, the most serious. */
export function attentionList(schools: SchoolSnapshot[], now = new Date()): AttentionItem[] {
  const out: AttentionItem[] = [];
  for (const s of schools) {
    const age = daysBetween(now, s.createdAt);
    let item: Omit<AttentionItem, "schoolId" | "name"> | null = null;
    if (s.status === "SUSPENDED") {
      item = { reason: "Suspended", priority: 0 };
    } else if (!s.lastLoginAt && age >= 7) {
      item = { reason: `Nobody has signed in since it joined ${age} days ago`, priority: 1 };
    } else if (s.students === 0 && age >= 7) {
      item = { reason: "No learners added yet", priority: 2 };
    } else if (s.lastLoginAt && daysBetween(now, s.lastLoginAt) >= 30) {
      item = { reason: `No sign-in for ${daysBetween(now, s.lastLoginAt)} days`, priority: 3 };
    }
    if (item) out.push({ schoolId: s.id, name: s.name, ...item });
  }
  return out.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
}

/** Schools that joined in each of the last `months` calendar months, oldest first. */
export function monthlyGrowth(createdAt: Date[], now = new Date(), months = 6): { label: string; count: number }[] {
  const buckets: { year: number; month: number; label: string; count: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    buckets.push({
      year: d.getUTCFullYear(),
      month: d.getUTCMonth(),
      label: MONTHS[d.getUTCMonth()],
      count: 0,
    });
  }
  for (const c of createdAt) {
    const b = buckets.find((x) => x.year === c.getUTCFullYear() && x.month === c.getUTCMonth());
    if (b) b.count += 1;
  }
  return buckets.map(({ label, count }) => ({ label, count }));
}

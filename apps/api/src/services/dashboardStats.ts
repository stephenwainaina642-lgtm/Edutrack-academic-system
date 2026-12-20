/** Small, pure helpers behind the dashboards, kept apart from the database so they can be tested. */

export interface Row {
  key: string;
  percent: number | null;
}
export interface GroupStat {
  label: string;
  learners: number;
  mean: number | null;
  passRate: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Mean and pass rate for each key. Learners without a mark are left out, never counted as zero. */
export function rollup(rows: Row[], passMark: number): GroupStat[] {
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    if (!groups.has(r.key)) groups.set(r.key, []);
    if (r.percent !== null) groups.get(r.key)!.push(r.percent);
  }
  return [...groups.entries()].map(([label, vals]) => ({
    label,
    learners: vals.length,
    mean: vals.length ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : null,
    passRate: vals.length ? round1((vals.filter((v) => v >= passMark).length / vals.length) * 100) : null,
  }));
}

/** Combines several exams' means, each counting in proportion to how many learners it covers. */
export function weightedMean(parts: { mean: number | null; n: number }[]): number | null {
  const usable = parts.filter((p) => p.mean !== null && p.n > 0);
  const total = usable.reduce((a, p) => a + p.n, 0);
  if (total === 0) return null;
  return round1(usable.reduce((a, p) => a + (p.mean as number) * p.n, 0) / total);
}

/** Counts per grade in the order the scale lists them, followed by any grade the scale did not mention. */
export function distribution(grades: (string | null)[], order: string[]): { grade: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const g of grades) if (g) counts.set(g, (counts.get(g) ?? 0) + 1);
  const known = order.filter((g) => counts.has(g));
  const extra = [...counts.keys()].filter((g) => !order.includes(g));
  return [...known, ...extra].map((grade) => ({ grade, count: counts.get(grade)! }));
}

/** Share of work done, as a whole percent. Null when there was nothing to do. */
export function percentDone(done: number, total: number): number | null {
  return total > 0 ? Math.round((done / total) * 100) : null;
}

/** Subjects ordered from strongest to weakest by mean; subjects with no marks go last. */
export function rankByMean<T extends { mean: number | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1));
}

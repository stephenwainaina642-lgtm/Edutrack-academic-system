/**
 * Suggested remarks for CBE report forms. Teachers can overwrite the facilitator's remark; these
 * give them a sensible starting point and fill the per-subject column. Wording is chosen with a
 * stable hash, so reprinting a form never changes what it says.
 */

export type Band = "EE" | "ME" | "AE" | "BE";

/** The band of a performance level such as EE2 or ME1. Null for scales that are not EE/ME/AE/BE. */
export function bandOf(level: string | null | undefined): Band | null {
  const b = (level ?? "").slice(0, 2).toUpperCase();
  return b === "EE" || b === "ME" || b === "AE" || b === "BE" ? b : null;
}

const SUBJECT_REMARKS: Record<Band, string[]> = {
  EE: ["Outstanding performance.", "Excellent work.", "Very good performance.", "Highly commendable effort."],
  ME: ["Good performance.", "Solid understanding.", "Good work; aim higher.", "Steady effort; keep it up."],
  AE: ["Shows some understanding; more practice needed.", "Needs more effort and practice.", "Can improve with regular practice."],
  BE: ["Requires extra support in this area.", "Needs close guidance and regular practice.", "Needs urgent attention."],
};

/** Small, stable string hash (FNV-1a) so the same learner and subject always get the same wording. */
export function stableIndex(key: string, size: number): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % size;
}

export function subjectRemark(level: string | null, seed: string): string {
  const band = bandOf(level);
  if (!band) return "";
  const bank = SUBJECT_REMARKS[band];
  return bank[stableIndex(seed, bank.length)];
}

/** "LUCKY MABIA" -> "Lucky Mabia". Names that already have mixed case are left alone. */
export function titleCase(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_m, sep: string, c: string) => sep + c.toUpperCase());
}

const OVERALL: Record<Band, string> = {
  EE: "has exceeded expectations this term, showing excellent understanding across the learning areas.",
  ME: "has met expectations this term, showing good understanding across most learning areas.",
  AE: "is approaching expectations this term. Regular practice and revision will help to move up a level.",
  BE: "found this term challenging and needs close support to build the basics.",
};

export interface RemarkSubject {
  name: string;
  level: string | null;
  percent: number | null;
}

/**
 * A short facilitator's remark from the learner's overall level, naming their strongest learning
 * area when it is at least meeting expectations and their weakest when it is below that.
 */
export function suggestFacilitatorRemark(firstName: string, overallLevel: string | null, subjects: RemarkSubject[]): string {
  const band = bandOf(overallLevel);
  if (!band) return "";
  const counted = subjects.filter((s) => s.percent !== null && bandOf(s.level));
  const parts = [`${titleCase(firstName)} ${OVERALL[band]}`];
  if (counted.length >= 2) {
    const best = counted.reduce((a, b) => ((b.percent as number) > (a.percent as number) ? b : a));
    const worst = counted.reduce((a, b) => ((b.percent as number) < (a.percent as number) ? b : a));
    const bestBand = bandOf(best.level);
    const worstBand = bandOf(worst.level);
    if (best !== worst && (bestBand === "EE" || bestBand === "ME") && band !== "BE") {
      parts.push(`${best.name} is a particular strength.`);
    }
    if (best !== worst && (worstBand === "AE" || worstBand === "BE")) {
      parts.push(`Extra support in ${worst.name} is strongly recommended.`);
    }
  }
  return parts.join(" ");
}

const WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six"];

/** "Term 3" -> "Three", as printed on the report form. Other names are left as they are. */
export function termWord(termName: string): string {
  const m = /^term\s*(\d)$/i.exec(termName.trim());
  return m && WORDS[Number(m[1])] ? WORDS[Number(m[1])] : termName;
}

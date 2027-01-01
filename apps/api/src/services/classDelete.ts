/** What still depends on a class. A class that holds learners, exams or fee items is never deleted. */
export interface ClassUsage {
  learners: number;
  exams: number;
  feeItems: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Why a class cannot be deleted yet, in words the administrator can act on, or null when it is safe.
 * Learners, exams and fees carry real results and money, so they are never removed along with the class.
 */
export function classDeleteBlocker(name: string, usage: ClassUsage): string | null {
  const parts: string[] = [];
  if (usage.learners > 0) parts.push(plural(usage.learners, "learner", "learners"));
  if (usage.exams > 0) parts.push(plural(usage.exams, "examination", "examinations"));
  if (usage.feeItems > 0) parts.push(plural(usage.feeItems, "fee item", "fee items"));
  if (parts.length === 0) return null;
  const todo: string[] = [];
  if (usage.learners > 0) todo.push("move the learners to another class");
  if (usage.exams > 0) todo.push("delete or finish with its examinations");
  if (usage.feeItems > 0) todo.push("remove its fee items");
  return `${name} cannot be deleted yet: it still has ${parts.join(", ")}. First ${todo.join(", then ")}.`;
}

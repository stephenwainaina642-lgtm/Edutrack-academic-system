import { prisma } from "../lib/prisma.js";

export const enrolKey = (studentId: string, subjectId: string) => `${studentId}|${subjectId}`;

/**
 * Which learners take which elective subjects. Compulsory subjects apply to everyone,
 * so callers check `subject.compulsory || set.has(enrolKey(...))`.
 */
export async function enrolledSet(studentIds: string[], subjectIds: string[]): Promise<Set<string>> {
  if (studentIds.length === 0 || subjectIds.length === 0) return new Set();
  const rows = await prisma.studentSubject.findMany({
    where: { studentId: { in: studentIds }, subjectId: { in: subjectIds } },
    select: { studentId: true, subjectId: true },
  });
  return new Set(rows.map((r) => enrolKey(r.studentId, r.subjectId)));
}

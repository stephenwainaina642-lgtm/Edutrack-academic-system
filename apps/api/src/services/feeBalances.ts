import { prisma } from "../lib/prisma.js";
import { currentTerm, feeTotals, statusOf, statementFor, topOwing, type FeeStatus } from "./fees.js";

export interface BalanceRow {
  studentId: string;
  admissionNumber: string;
  name: string;
  className: string;
  streamId: string;
  guardianName: string | null;
  guardianPhone: string | null;
  residence: string | null;
  charged: number;
  adjustments: number;
  paid: number;
  /** Owed for the chosen term alone. */
  termBalance: number;
  /** Owed in total, including earlier terms. */
  balance: number;
  status: FeeStatus;
}

/** Every active learner's account for one term, with arrears from earlier terms included. */
export async function schoolBalances(
  schoolId: string,
  termId: string,
  filter: { streamId?: string; classLevelId?: string } = {},
): Promise<BalanceRow[] | null> {
  const term = await prisma.term.findFirst({ where: { id: termId, academicYear: { schoolId } } });
  if (!term) return null;
  const terms = await prisma.term.findMany({
    where: { academicYear: { schoolId }, startDate: { lte: term.startDate } },
    select: { id: true, startDate: true },
  });
  const termIds = terms.map((t) => t.id);
  const [students, items, payments, adjustments] = await Promise.all([
    prisma.student.findMany({
      where: {
        schoolId,
        active: true,
        ...(filter.streamId ? { streamId: filter.streamId } : {}),
        ...(filter.classLevelId ? { stream: { classLevelId: filter.classLevelId } } : {}),
      },
      include: { stream: { include: { classLevel: true } } },
      orderBy: [{ stream: { classLevel: { order: "asc" } } }, { lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.feeItem.findMany({ where: { schoolId, termId: { in: termIds } } }),
    prisma.feePayment.findMany({ where: { schoolId, termId: { in: termIds } }, select: { studentId: true, termId: true, amount: true, voidedAt: true } }),
    prisma.feeAdjustment.findMany({ where: { schoolId, termId: { in: termIds } }, select: { studentId: true, termId: true, amount: true } }),
  ]);

  const paysBy = new Map<string, typeof payments>();
  for (const p of payments) paysBy.set(p.studentId, [...(paysBy.get(p.studentId) ?? []), p]);
  const adjBy = new Map<string, typeof adjustments>();
  for (const a of adjustments) adjBy.set(a.studentId, [...(adjBy.get(a.studentId) ?? []), a]);

  return students.map((s) => {
    const rows = statementFor({
      terms,
      items,
      learner: { classLevelId: s.stream.classLevelId, residence: s.residence },
      payments: paysBy.get(s.id) ?? [],
      adjustments: adjBy.get(s.id) ?? [],
    });
    const row = rows.find((r) => r.termId === termId) ?? { charged: 0, adjustments: 0, paid: 0, balance: 0, cumulative: 0 };
    return {
      studentId: s.id,
      admissionNumber: s.admissionNumber,
      name: `${s.firstName} ${s.lastName}`,
      className: `${s.stream.classLevel.name} ${s.stream.name}`,
      streamId: s.streamId,
      guardianName: s.guardianName ?? null,
      guardianPhone: s.guardianPhone ?? null,
      residence: s.residence ?? null,
      charged: row.charged,
      adjustments: row.adjustments,
      paid: row.paid,
      termBalance: row.balance,
      balance: row.cumulative,
      status: statusOf(row.charged + row.adjustments, row.cumulative),
    };
  });
}

/** The bursar's opening view: this term's collection, who owes the most and what came in this week. */
export async function feeDashboard(schoolId: string) {
  const terms = await prisma.term.findMany({ where: { academicYear: { schoolId } }, include: { academicYear: true } });
  const term = currentTerm(terms);
  if (!term) return null;
  const rows = (await schoolBalances(schoolId, term.id)) ?? [];
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const week = await prisma.feePayment.aggregate({
    where: { schoolId, termId: term.id, voidedAt: null, paidAt: { gte: weekAgo } },
    _sum: { amount: true },
    _count: { _all: true },
  });
  return {
    termId: term.id,
    term: `${term.name} ${term.academicYear.name}`,
    ...feeTotals(rows),
    lastSevenDays: { amount: week._sum.amount ?? 0, payments: week._count._all },
    topOwing: topOwing(rows, 8).map((r) => ({
      studentId: r.studentId,
      name: r.name,
      admissionNumber: r.admissionNumber,
      className: r.className,
      balance: r.balance,
      guardianPhone: r.guardianPhone,
    })),
  };
}

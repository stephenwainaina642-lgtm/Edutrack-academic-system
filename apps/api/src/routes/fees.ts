import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { FEE_OFFICE, FEE_STRUCTURE, LEADERSHIP } from "../services/permissions.js";
import { schoolBalances } from "../services/feeBalances.js";
import { REMINDER_MAX_NOTE, REMINDER_MAX_PER_SEND, planFeeReminders, smsLength } from "../services/feeReminders.js";
import { dailySmsCap, sendSms, smsAllowance, smsConfigured, startOfNairobiDay } from "../services/messaging.js";
import {
  amountProblem,
  formatReceiptNo,
  normaliseReference,
  receiptSeq,
  referenceRequired,
  statementFor,
  type PaymentMethod,
} from "../services/fees.js";

export const feesRouter = Router();

feesRouter.use(requireRole(...FEE_OFFICE));
const leadership = requireRole(...LEADERSHIP);
// The fee structure is the bursar's to maintain; waivers and voiding stay with leadership.
const feeStructure = requireRole(...FEE_STRUCTURE);

const termOf = (schoolId: string, termId: string) =>
  prisma.term.findFirst({ where: { id: termId, academicYear: { schoolId } }, include: { academicYear: { select: { name: true } } } });

const isUniqueViolation = (e: unknown) => (e as { code?: string } | null)?.code === "P2002";

// ---- Fee structure -----------------------------------------------------------------------------------

feesRouter.get(
  "/items",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const termId = z.string().parse(req.query.termId);
    const items = await prisma.feeItem.findMany({
      where: { schoolId, termId },
      include: { classLevel: { select: { id: true, name: true } } },
      orderBy: [{ classLevel: { order: "asc" } }, { name: "asc" }],
    });
    res.json({ items });
  }),
);

const itemBody = z.object({
  termId: z.string(),
  classLevelId: z.string().nullable().optional(),
  name: z.string().trim().min(1).max(80),
  amount: z.number().int().min(0).max(10_000_000),
  appliesTo: z.enum(["ALL", "BOARDERS", "DAY_SCHOLARS"]).default("ALL"),
});

feesRouter.post(
  "/items",
  feeStructure,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const b = itemBody.parse(req.body);
    if (!(await termOf(schoolId, b.termId))) return res.status(404).json({ error: "Term not found" });
    if (b.classLevelId && !(await prisma.classLevel.findFirst({ where: { id: b.classLevelId, schoolId } }))) {
      return res.status(404).json({ error: "Class not found" });
    }
    const item = await prisma.feeItem.create({ data: { ...b, classLevelId: b.classLevelId ?? null, schoolId } });
    await audit({ schoolId, userId: req.user!.id, action: "fees.item.create", entity: "FeeItem", entityId: item.id, metadata: { name: b.name, amount: b.amount } });
    res.status(201).json(item);
  }),
);

feesRouter.patch(
  "/items/:id",
  feeStructure,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const b = itemBody.pick({ name: true, amount: true, appliesTo: true }).partial().parse(req.body);
    const done = await prisma.feeItem.updateMany({ where: { id: req.params.id, schoolId }, data: b });
    if (done.count === 0) return res.status(404).json({ error: "Fee item not found" });
    await audit({ schoolId, userId: req.user!.id, action: "fees.item.update", entity: "FeeItem", entityId: req.params.id, metadata: b });
    res.json({ ok: true });
  }),
);

feesRouter.delete(
  "/items/:id",
  feeStructure,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const done = await prisma.feeItem.deleteMany({ where: { id: req.params.id, schoolId } });
    if (done.count === 0) return res.status(404).json({ error: "Fee item not found" });
    await audit({ schoolId, userId: req.user!.id, action: "fees.item.delete", entity: "FeeItem", entityId: req.params.id });
    res.json({ ok: true });
  }),
);

/** Copy last term's structure into a new term, once. */
feesRouter.post(
  "/items/copy",
  feeStructure,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { fromTermId, toTermId } = z.object({ fromTermId: z.string(), toTermId: z.string() }).parse(req.body);
    if (fromTermId === toTermId) return res.status(400).json({ error: "Choose two different terms." });
    if (!(await termOf(schoolId, fromTermId)) || !(await termOf(schoolId, toTermId))) {
      return res.status(404).json({ error: "Term not found" });
    }
    if ((await prisma.feeItem.count({ where: { schoolId, termId: toTermId } })) > 0) {
      return res.status(409).json({ error: "That term already has fees. Delete them first or add to them by hand." });
    }
    const from = await prisma.feeItem.findMany({ where: { schoolId, termId: fromTermId } });
    if (from.length === 0) return res.status(400).json({ error: "The term you are copying from has no fees." });
    await prisma.feeItem.createMany({
      data: from.map((i) => ({ schoolId, termId: toTermId, classLevelId: i.classLevelId, name: i.name, amount: i.amount, appliesTo: i.appliesTo })),
    });
    await audit({ schoolId, userId: req.user!.id, action: "fees.item.copy", entity: "Term", entityId: toTermId, metadata: { copied: from.length } });
    res.status(201).json({ copied: from.length });
  }),
);

// ---- Balances and summary ----------------------------------------------------------------------------------

feesRouter.get(
  "/balances",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const q = z
      .object({ termId: z.string(), streamId: z.string().optional(), classLevelId: z.string().optional() })
      .parse(req.query);
    const rows = await schoolBalances(schoolId, q.termId, { streamId: q.streamId, classLevelId: q.classLevelId });
    if (!rows) return res.status(404).json({ error: "Term not found" });
    res.json({ balances: rows });
  }),
);

feesRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const termId = z.string().parse(req.query.termId);
    const rows = await schoolBalances(schoolId, termId);
    if (!rows) return res.status(404).json({ error: "Term not found" });

    const expected = rows.reduce((n, r) => n + r.charged + r.adjustments, 0);
    const collected = rows.reduce((n, r) => n + r.paid, 0);
    const outstanding = rows.reduce((n, r) => n + Math.max(0, r.balance), 0);
    const byClass = new Map<string, { className: string; expected: number; collected: number; outstanding: number; learners: number; owing: number }>();
    for (const r of rows) {
      const c = byClass.get(r.className) ?? { className: r.className, expected: 0, collected: 0, outstanding: 0, learners: 0, owing: 0 };
      c.expected += r.charged + r.adjustments;
      c.collected += r.paid;
      c.outstanding += Math.max(0, r.balance);
      c.learners += 1;
      if (r.balance > 0) c.owing += 1;
      byClass.set(r.className, c);
    }
    const methods = await prisma.feePayment.groupBy({
      by: ["method"],
      where: { schoolId, termId, voidedAt: null },
      _sum: { amount: true },
      _count: { _all: true },
    });
    const recent = await prisma.feePayment.findMany({
      where: { schoolId, termId, voidedAt: null },
      orderBy: { paidAt: "desc" },
      take: 8,
      include: { student: { select: { firstName: true, lastName: true } } },
    });
    res.json({
      expected,
      collected,
      outstanding,
      collectionRate: expected > 0 ? Math.round((collected / expected) * 1000) / 10 : null,
      learners: rows.length,
      owing: rows.filter((r) => r.balance > 0).length,
      byClass: [...byClass.values()],
      byMethod: methods.map((m) => ({ method: m.method, amount: m._sum.amount ?? 0, count: m._count._all })),
      recent: recent.map((p) => ({
        id: p.id,
        receiptNo: p.receiptNo,
        amount: p.amount,
        method: p.method,
        paidAt: p.paidAt,
        learner: `${p.student.firstName} ${p.student.lastName}`,
      })),
    });
  }),
);

// ---- One learner -------------------------------------------------------------------------------------------------

feesRouter.get(
  "/learner/:studentId",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const student = await prisma.student.findFirst({
      where: { id: req.params.studentId, schoolId },
      include: { stream: { include: { classLevel: true } } },
    });
    if (!student) return res.status(404).json({ error: "Learner not found" });
    const [terms, items, payments, adjustments] = await Promise.all([
      prisma.term.findMany({ where: { academicYear: { schoolId } }, include: { academicYear: { select: { name: true } } }, orderBy: { startDate: "asc" } }),
      prisma.feeItem.findMany({ where: { schoolId } }),
      prisma.feePayment.findMany({
        where: { schoolId, studentId: student.id },
        orderBy: { paidAt: "desc" },
        include: { recordedBy: { select: { firstName: true, lastName: true } } },
      }),
      prisma.feeAdjustment.findMany({
        where: { schoolId, studentId: student.id },
        orderBy: { createdAt: "desc" },
        include: { createdBy: { select: { firstName: true, lastName: true } } },
      }),
    ]);
    const statement = statementFor({
      terms,
      items,
      learner: { classLevelId: student.stream.classLevelId, residence: student.residence },
      payments,
      adjustments,
    }).map((r) => {
      const t = terms.find((x) => x.id === r.termId)!;
      return { ...r, term: `${t.name} ${t.academicYear.name}` };
    });
    res.json({
      student: {
        id: student.id,
        admissionNumber: student.admissionNumber,
        name: `${student.firstName} ${student.lastName}`,
        className: `${student.stream.classLevel.name} ${student.stream.name}`,
        residence: student.residence,
        guardianName: student.guardianName,
        guardianPhone: student.guardianPhone,
      },
      statement,
      payments: payments.map((p) => ({
        id: p.id,
        termId: p.termId,
        receiptNo: p.receiptNo,
        amount: p.amount,
        method: p.method,
        reference: p.reference,
        paidAt: p.paidAt,
        note: p.note,
        voidedAt: p.voidedAt,
        voidReason: p.voidReason,
        recordedBy: `${p.recordedBy.firstName} ${p.recordedBy.lastName}`,
      })),
      adjustments: adjustments.map((a) => ({
        id: a.id,
        termId: a.termId,
        amount: a.amount,
        reason: a.reason,
        createdAt: a.createdAt,
        createdBy: `${a.createdBy.firstName} ${a.createdBy.lastName}`,
      })),
    });
  }),
);

// ---- Payments -------------------------------------------------------------------------------------------------------

const paymentBody = z.object({
  studentId: z.string(),
  termId: z.string(),
  amount: z.number(),
  method: z.enum(["CASH", "MPESA", "BANK", "CHEQUE", "OTHER"]),
  reference: z.string().trim().max(60).optional(),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD").optional(),
  note: z.string().trim().max(200).optional(),
});

feesRouter.post(
  "/payments",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const b = paymentBody.parse(req.body);
    const bad = amountProblem(b.amount);
    if (bad) return res.status(400).json({ error: bad });
    if (referenceRequired(b.method as PaymentMethod) && !b.reference) {
      return res.status(400).json({ error: "Enter the M-Pesa code, bank slip or cheque number so this payment can be traced." });
    }
    const [student, term] = await Promise.all([
      prisma.student.findFirst({ where: { id: b.studentId, schoolId }, select: { id: true, firstName: true, lastName: true } }),
      termOf(schoolId, b.termId),
    ]);
    if (!student) return res.status(404).json({ error: "Learner not found" });
    if (!term) return res.status(404).json({ error: "Term not found" });

    let paidAt = new Date();
    if (b.paidAt) {
      paidAt = new Date(`${b.paidAt}T12:00:00+03:00`);
      if (paidAt.getTime() > Date.now() + 36 * 3600_000) return res.status(400).json({ error: "The payment date cannot be in the future." });
    }

    const reference = b.reference ? normaliseReference(b.reference) : undefined;
    if (reference && b.method !== "CASH") {
      const dup = await prisma.feePayment.findFirst({
        where: { schoolId, reference, voidedAt: null },
        include: { student: { select: { firstName: true, lastName: true } } },
      });
      if (dup) {
        return res.status(409).json({
          error: `Reference ${reference} is already recorded on receipt ${dup.receiptNo} for ${dup.student.firstName} ${dup.student.lastName}.`,
        });
      }
    }

    const year = paidAt.getFullYear();
    for (let attempt = 0; attempt < 4; attempt++) {
      const last = await prisma.feePayment.findFirst({
        where: { schoolId, receiptNo: { startsWith: `RCP-${year}-` } },
        orderBy: { receiptNo: "desc" },
        select: { receiptNo: true },
      });
      const receiptNo = formatReceiptNo(year, receiptSeq(last?.receiptNo, year) + 1);
      try {
        const payment = await prisma.feePayment.create({
          data: {
            schoolId,
            studentId: student.id,
            termId: term.id,
            amount: b.amount,
            method: b.method,
            reference: reference ?? null,
            receiptNo,
            paidAt,
            recordedById: req.user!.id,
            note: b.note ?? null,
          },
        });
        await audit({
          schoolId,
          userId: req.user!.id,
          action: "fees.payment",
          entity: "FeePayment",
          entityId: payment.id,
          metadata: { receiptNo, amount: b.amount, method: b.method },
        });
        return res.status(201).json({ id: payment.id, receiptNo });
      } catch (e) {
        // Two people recording at once can pick the same number; try the next one.
        if (!isUniqueViolation(e) || attempt === 3) throw e;
      }
    }
  }),
);

/** Everything a printed receipt needs. */
feesRouter.get(
  "/payments/:id/receipt",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const p = await prisma.feePayment.findFirst({
      where: { id: req.params.id, schoolId },
      include: {
        student: { include: { stream: { include: { classLevel: true } } } },
        term: { include: { academicYear: { select: { name: true } } } },
        recordedBy: { select: { firstName: true, lastName: true } },
        school: { select: { name: true, county: true } },
      },
    });
    if (!p) return res.status(404).json({ error: "Receipt not found" });
    const [terms, items, payments, adjustments] = await Promise.all([
      prisma.term.findMany({ where: { academicYear: { schoolId }, startDate: { lte: p.term.startDate } }, select: { id: true, startDate: true } }),
      prisma.feeItem.findMany({ where: { schoolId } }),
      prisma.feePayment.findMany({ where: { schoolId, studentId: p.studentId } }),
      prisma.feeAdjustment.findMany({ where: { schoolId, studentId: p.studentId } }),
    ]);
    const row = statementFor({
      terms,
      items,
      learner: { classLevelId: p.student.stream.classLevelId, residence: p.student.residence },
      payments,
      adjustments,
    }).find((r) => r.termId === p.termId);
    res.json({
      receiptNo: p.receiptNo,
      school: p.school.name,
      county: p.school.county,
      learner: `${p.student.firstName} ${p.student.lastName}`,
      admissionNumber: p.student.admissionNumber,
      className: `${p.student.stream.classLevel.name} ${p.student.stream.name}`,
      guardianName: p.student.guardianName,
      term: `${p.term.name} ${p.term.academicYear.name}`,
      amount: p.amount,
      method: p.method,
      reference: p.reference,
      paidAt: p.paidAt,
      recordedBy: `${p.recordedBy.firstName} ${p.recordedBy.lastName}`,
      voided: !!p.voidedAt,
      balanceAfter: row?.cumulative ?? null,
    });
  }),
);

feesRouter.post(
  "/payments/:id/void",
  leadership,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { reason } = z.object({ reason: z.string().trim().min(3, "Give a reason").max(200) }).parse(req.body);
    const p = await prisma.feePayment.findFirst({ where: { id: req.params.id, schoolId } });
    if (!p) return res.status(404).json({ error: "Payment not found" });
    if (p.voidedAt) return res.status(409).json({ error: "This payment is already voided." });
    await prisma.feePayment.update({ where: { id: p.id }, data: { voidedAt: new Date(), voidReason: reason } });
    await audit({ schoolId, userId: req.user!.id, action: "fees.void", entity: "FeePayment", entityId: p.id, metadata: { receiptNo: p.receiptNo, amount: p.amount, reason } });
    res.json({ ok: true });
  }),
);

// ---- Waivers and corrections ----------------------------------------------------------------------------------------

feesRouter.post(
  "/adjustments",
  leadership,
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const b = z
      .object({
        studentId: z.string(),
        termId: z.string(),
        amount: z.number(),
        reason: z.string().trim().min(3, "Give a reason").max(200),
      })
      .parse(req.body);
    const bad = amountProblem(b.amount, { allowNegative: true });
    if (bad) return res.status(400).json({ error: bad });
    const [student, term] = await Promise.all([
      prisma.student.findFirst({ where: { id: b.studentId, schoolId }, select: { id: true } }),
      termOf(schoolId, b.termId),
    ]);
    if (!student) return res.status(404).json({ error: "Learner not found" });
    if (!term) return res.status(404).json({ error: "Term not found" });
    const adj = await prisma.feeAdjustment.create({
      data: { schoolId, studentId: b.studentId, termId: b.termId, amount: b.amount, reason: b.reason, createdById: req.user!.id },
    });
    await audit({ schoolId, userId: req.user!.id, action: "fees.adjustment", entity: "FeeAdjustment", entityId: adj.id, metadata: { amount: b.amount, reason: b.reason } });
    res.status(201).json({ id: adj.id });
  }),
);

// ---- Reminders to guardians -------------------------------------------------------------------------------

const reminderBody = z.object({
  termId: z.string().min(1),
  streamId: z.string().optional(),
  classLevelId: z.string().optional(),
  minBalance: z.number().int().min(1).max(10_000_000).default(1),
  remindAfterDays: z.number().int().min(0).max(90).default(7),
  note: z.string().max(400).optional(),
  studentIds: z.array(z.string()).max(2000).optional(),
});

async function reminderPlan(schoolId: string, input: z.infer<typeof reminderBody>) {
  const [school, term, rows, optOuts] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } }),
    prisma.term.findFirst({ where: { id: input.termId, academicYear: { schoolId } }, include: { academicYear: true } }),
    schoolBalances(schoolId, input.termId, { streamId: input.streamId, classLevelId: input.classLevelId }),
    prisma.guardianOptOut.findMany({ where: { schoolId }, select: { phone: true } }),
  ]);
  if (!school || !term || !rows) return null;

  const owingIds = rows.filter((r) => r.balance >= input.minBalance).map((r) => r.studentId);
  const recent = owingIds.length
    ? await prisma.messageLog.findMany({
        where: { schoolId, purpose: "FEE_REMINDER", status: "SENT", studentId: { in: owingIds } },
        orderBy: { createdAt: "desc" },
        select: { studentId: true, createdAt: true },
      })
    : [];
  const lastReminded = new Map<string, Date>();
  for (const m of recent) if (!lastReminded.has(m.studentId)) lastReminded.set(m.studentId, m.createdAt);

  const plan = planFeeReminders({
    rows,
    school: school.name,
    term: `${term.name} ${term.academicYear.name}`,
    note: input.note,
    minBalance: input.minBalance,
    remindAfterDays: input.remindAfterDays,
    lastReminded,
    optedOut: new Set<string>(optOuts.map((o: { phone: string }) => o.phone)),
    onlyIds: input.studentIds ? new Set(input.studentIds) : null,
  });
  return { ...plan, owing: owingIds.length };
}

/** Reminders are messages to guardians, so they follow the school's guardian-messaging switch as well as the fees one. */
const messagingOn = (req: { disabledModules?: string[] }) => !(req.disabledModules ?? []).includes("guardian_messages");
const MESSAGING_OFF = "Messaging guardians is not part of your school's plan. Contact EduTrack to add it.";

feesRouter.post(
  "/reminders/preview",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    if (!messagingOn(req)) return res.status(403).json({ error: MESSAGING_OFF, code: "MODULE_DISABLED" });
    const input = reminderBody.parse(req.body);
    const plan = await reminderPlan(schoolId, input);
    if (!plan) return res.status(404).json({ error: "Term not found" });
    const sample = plan.items[0]?.body ?? "";
    const length = smsLength(sample);
    res.json({
      live: smsConfigured(),
      owing: plan.owing,
      willSend: plan.items.length,
      segmentsEach: length.segments,
      unicode: length.unicode,
      maxNote: REMINDER_MAX_NOTE,
      tooMany: plan.items.length > REMINDER_MAX_PER_SEND,
      limit: REMINDER_MAX_PER_SEND,
      skippedCount: plan.skipped.length,
      skipped: plan.skipped.slice(0, 100),
      samples: plan.items.slice(0, 3).map((i) => ({ name: i.name, className: i.className, to: i.to, balance: i.balance, body: i.body })),
    });
  }),
);

// One send at a time per school, so a double click cannot message the same guardians twice.
const sending = new Set<string>();

feesRouter.post(
  "/reminders/send",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const userId = req.user!.id;
    if (!messagingOn(req)) return res.status(403).json({ error: MESSAGING_OFF, code: "MODULE_DISABLED" });
    const input = reminderBody.parse(req.body);
    if (sending.has(schoolId)) return res.status(409).json({ error: "Reminders are already being sent. Wait for them to finish." });
    sending.add(schoolId);
    try {
      const plan = await reminderPlan(schoolId, input);
      if (!plan) return res.status(404).json({ error: "Term not found" });
      if (plan.items.length === 0) return res.status(400).json({ error: "There is nobody to remind with these settings." });
      if (plan.items.length > REMINDER_MAX_PER_SEND) {
        return res.status(400).json({ error: `That would send ${plan.items.length} reminders. Send one class at a time (limit ${REMINDER_MAX_PER_SEND}).` });
      }

      // One school cannot run up an unlimited SMS bill in a day, whether by mistake or by a stolen sign-in.
      const usedToday = await prisma.messageLog.count({ where: { schoolId, channel: "SMS", createdAt: { gte: startOfNairobiDay() } } });
      if (smsAllowance(usedToday, dailySmsCap(), plan.items.length).blocked) {
        return res.status(429).json({ error: `This school has reached its daily SMS limit (${dailySmsCap()}). Try again tomorrow, or ask EduTrack support to raise it.` });
      }

      const counts = { sent: 0, failed: 0, dryRun: 0 };
      const failures: { name: string; error: string }[] = [];
      const queue = [...plan.items];
      const worker = async () => {
        for (let item = queue.shift(); item; item = queue.shift()) {
          const outcome = await sendSms(item.to, item.body);
          await prisma.messageLog.create({
            data: {
              schoolId,
              studentId: item.studentId,
              channel: "SMS",
              recipient: item.to,
              body: item.body,
              status: outcome.status,
              deliveryStatus: outcome.status === "SENT" ? "PENDING" : null,
              error: outcome.error ?? null,
              providerRef: outcome.providerRef ?? null,
              sentById: userId,
              purpose: "FEE_REMINDER",
            },
          });
          if (outcome.status === "SENT") counts.sent++;
          else if (outcome.status === "DRY_RUN") counts.dryRun++;
          else {
            counts.failed++;
            failures.push({ name: item.name, error: outcome.error ?? "Unknown error" });
          }
        }
      };
      await Promise.all(Array.from({ length: 5 }, worker));

      await audit({
        schoolId,
        userId,
        action: "fees.reminders.send",
        entity: "Term",
        entityId: input.termId,
        metadata: { ...counts, skipped: plan.skipped.length },
      });
      res.json({ ...counts, skipped: plan.skipped.length, failures: failures.slice(0, 50) });
    } finally {
      sending.delete(schoolId);
    }
  }),
);

feesRouter.get(
  "/reminders/history",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const logs = await prisma.messageLog.findMany({
      where: { schoolId, purpose: "FEE_REMINDER" },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { student: { select: { firstName: true, lastName: true, admissionNumber: true } } },
    });
    res.json({
      reminders: logs.map((l) => ({
        id: l.id,
        createdAt: l.createdAt,
        recipient: l.recipient,
        status: l.status,
        deliveryStatus: l.deliveryStatus,
        deliveryError: l.deliveryError,
        error: l.error,
        learner: `${l.student.firstName} ${l.student.lastName}`,
        admissionNumber: l.student.admissionNumber,
      })),
    });
  }),
);

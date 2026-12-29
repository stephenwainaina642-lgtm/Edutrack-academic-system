import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { phoneOptedOut } from "../services/optOut.js";
import { computeExamResults } from "../services/results.js";
import {
  buildResultsEmail,
  buildResultsSms,
  emailConfigured,
  isEmail,
  normalizeKenyanPhone,
  sendEmail,
  sendSms,
  smsConfigured,
  type ResultMessageInput,
  dailySmsCap,
  smsAllowance,
  startOfNairobiDay,
} from "../services/messaging.js";
import { ACADEMIC_OFFICE, LEADERSHIP } from "../services/permissions.js";

export const messagesRouter = Router();

// Results go to guardians, so only people who manage results can send them.
messagesRouter.use(requireRole(...ACADEMIC_OFFICE));

const MAX_PER_SEND = 500;
const sendingResults = new Set<string>();

const bodySchema = z.object({
  examId: z.string().min(1),
  streamId: z.string().optional(),
  channel: z.enum(["SMS", "EMAIL"]),
  studentIds: z.array(z.string()).optional(),
  resend: z.boolean().optional(),
});

interface Item {
  studentId: string;
  name: string;
  to: string;
  subject?: string;
  body: string;
}

/** Works out exactly what would be sent. Message text is always built here, never taken from the client. */
async function buildPlan(schoolId: string, input: z.infer<typeof bodySchema>) {
  const data = await computeExamResults(schoolId, input.examId, { streamId: input.streamId || undefined });
  if (!data) return { error: { code: 404, message: "Exam not found" } } as const;
  if (data.exam.status !== "PUBLISHED" && data.exam.status !== "CLOSED") {
    return { error: { code: 409, message: "Results can only be sent to guardians once the exam is published" } } as const;
  }

  const [school, optOuts, contacts] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } }),
    input.channel === "SMS" ? prisma.guardianOptOut.findMany({ where: { schoolId }, select: { phone: true } }) : Promise.resolve([] as { phone: string }[]),
    prisma.student.findMany({
      where: { id: { in: data.results.map((r) => r.studentId) } },
      select: { id: true, guardianPhone: true, guardianEmail: true },
    }),
  ]);
  const contactOf = new Map(contacts.map((c) => [c.id, c]));
  const only = input.studentIds ? new Set(input.studentIds) : null;
  const stopped = new Set<string>(optOuts.map((o: { phone: string }) => o.phone));
  const rankedCount = data.results.filter((r) => r.rank !== null).length;
  const cbc = data.exam.curriculum === "CBC_CBE";

  const items: Item[] = [];
  const skipped: { studentId: string; name: string; reason: string }[] = [];

  for (const r of data.results) {
    if (only && !only.has(r.studentId)) continue;
    if (r.meanPercent === null) {
      skipped.push({ studentId: r.studentId, name: r.name, reason: "No results to send" });
      continue;
    }
    const c = contactOf.get(r.studentId);
    let to: string | null = null;
    if (input.channel === "SMS") {
      to = normalizeKenyanPhone(c?.guardianPhone);
      if (!to) {
        skipped.push({ studentId: r.studentId, name: r.name, reason: c?.guardianPhone ? "Guardian phone number is not valid" : "No guardian phone number" });
        continue;
      }
      if (phoneOptedOut(to, stopped)) {
        skipped.push({ studentId: r.studentId, name: r.name, reason: "Guardian asked not to receive SMS" });
        continue;
      }
    } else {
      const e = c?.guardianEmail?.trim() ?? null;
      if (!isEmail(e)) {
        skipped.push({ studentId: r.studentId, name: r.name, reason: e ? "Guardian email is not valid" : "No guardian email" });
        continue;
      }
      to = e;
    }
    const m: ResultMessageInput = {
      school: school?.name ?? "School",
      learner: r.name,
      exam: data.exam.name,
      term: data.exam.term,
      year: data.exam.year,
      cbc,
      ranked: data.exam.rankingPolicy !== "NONE",
      meanPercent: r.meanPercent,
      meanGrade: r.meanGrade,
      rank: r.rank,
      rankedCount,
      totalPoints: r.totalPoints,
      subjects: r.subjects.map((s) => ({ subject: s.subject, status: s.status, percent: s.percent, grade: s.grade })),
    };
    if (input.channel === "SMS") items.push({ studentId: r.studentId, name: r.name, to, body: buildResultsSms(m) });
    else {
      const mail = buildResultsEmail(m);
      items.push({ studentId: r.studentId, name: r.name, to, subject: mail.subject, body: mail.body });
    }
  }
  return { data, items, skipped } as const;
}

messagesRouter.get("/status", (_req, res) => {
  res.json({ sms: smsConfigured() ? "live" : "dry-run", email: emailConfigured() ? "live" : "dry-run" });
});

messagesRouter.post(
  "/results/preview",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const input = bodySchema.parse(req.body);
    const plan = await buildPlan(schoolId, input);
    if (plan.error) return res.status(plan.error.code).json({ error: plan.error.message });

    const already = await prisma.messageLog.findMany({
      where: { schoolId, examId: input.examId, channel: input.channel, status: "SENT", studentId: { in: plan.items.map((i) => i.studentId) } },
      select: { studentId: true },
    });
    const sentBefore = new Set(already.map((a) => a.studentId));
    res.json({
      channel: input.channel,
      live: input.channel === "SMS" ? smsConfigured() : emailConfigured(),
      willSend: plan.items.filter((i) => !sentBefore.has(i.studentId)).length,
      alreadySent: sentBefore.size,
      skipped: plan.skipped.slice(0, 100),
      skippedCount: plan.skipped.length,
      samples: plan.items.slice(0, 3).map((i) => ({ name: i.name, to: i.to, subject: i.subject, body: i.body })),
      tooMany: plan.items.length > MAX_PER_SEND,
    });
  }),
);

messagesRouter.post(
  "/results/send",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const input = bodySchema.parse(req.body);
    // Sending again to people who already got a message costs money, so it stays with leadership.
    if (input.resend && !LEADERSHIP.includes(req.user!.role) && req.user!.role !== "SUPER_ADMIN") {
      return res.status(403).json({ error: "Only the principal, deputy or school administrator can send a message again" });
    }
    // One send at a time per school, so a double click or a second tab cannot message everyone twice.
    if (sendingResults.has(schoolId)) return res.status(409).json({ error: "Messages are already being sent. Wait for them to finish." });
    sendingResults.add(schoolId);
    res.once("close", () => sendingResults.delete(schoolId));
    const plan = await buildPlan(schoolId, input);
    if (plan.error) return res.status(plan.error.code).json({ error: plan.error.message });

    let items = [...plan.items];
    if (!input.resend) {
      const already = await prisma.messageLog.findMany({
        where: { schoolId, examId: input.examId, channel: input.channel, status: "SENT", studentId: { in: items.map((i) => i.studentId) } },
        select: { studentId: true },
      });
      const done = new Set(already.map((a) => a.studentId));
      items = items.filter((i) => !done.has(i.studentId));
    }
    if (items.length > MAX_PER_SEND) {
      return res.status(400).json({ error: `That would send ${items.length} messages. Send one class at a time (limit ${MAX_PER_SEND}).` });
    }

    if (input.channel === "SMS") {
      const usedToday = await prisma.messageLog.count({ where: { schoolId, channel: "SMS", createdAt: { gte: startOfNairobiDay() } } });
      if (smsAllowance(usedToday, dailySmsCap(), items.length).blocked) {
        return res.status(429).json({ error: `This school has reached its daily SMS limit (${dailySmsCap()}). Try again tomorrow, or ask EduTrack support to raise it.` });
      }
    }

    const counts = { sent: 0, failed: 0, dryRun: 0 };
    const failures: { name: string; error: string }[] = [];
    const userId = req.user!.id;

    // A few at a time: fast enough for a class, gentle on the provider.
    const queue = [...items];
    const worker = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const outcome =
          input.channel === "SMS" ? await sendSms(item.to, item.body) : await sendEmail(item.to, item.subject ?? "Exam results", item.body);
        await prisma.messageLog.create({
          data: {
            schoolId,
            studentId: item.studentId,
            examId: input.examId,
            channel: input.channel,
            recipient: item.to,
            body: item.body,
            status: outcome.status,
            // Only a real SMS the provider accepted has a network answer to wait for.
            deliveryStatus: input.channel === "SMS" && outcome.status === "SENT" ? "PENDING" : null,
            error: outcome.error ?? null,
            providerRef: outcome.providerRef ?? null,
            sentById: userId,
            purpose: "RESULTS",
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
    await Promise.all(Array.from({ length: Math.min(5, items.length) }, worker));

    await audit({
      schoolId,
      userId,
      action: "messages.send_results",
      entity: "Exam",
      entityId: input.examId,
      metadata: { channel: input.channel, ...counts },
    });
    res.json({ ...counts, skipped: plan.skipped.length, failures: failures.slice(0, 50) });
  }),
);

messagesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const examId = typeof req.query.examId === "string" && req.query.examId ? req.query.examId : undefined;
    const logs = await prisma.messageLog.findMany({
      // Fee reminders carry balances, so they are shown only to the people who handle fees, never in this list.
      where: { schoolId, ...(examId ? { examId } : {}), OR: [{ purpose: null }, { purpose: { not: "FEE_REMINDER" } }] },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { student: { select: { firstName: true, lastName: true, admissionNumber: true } } },
    });
    res.json({
      messages: logs.map((l) => ({
        id: l.id,
        createdAt: l.createdAt,
        channel: l.channel,
        recipient: l.recipient,
        status: l.status,
        error: l.error,
        deliveryStatus: l.deliveryStatus,
        deliveredAt: l.deliveredAt,
        deliveryError: l.deliveryError,
        learner: `${l.student.firstName} ${l.student.lastName}`,
        admissionNumber: l.student.admissionNumber,
      })),
    });
  }),
);

// ---- Guardians who asked to stop receiving SMS ------------------------------------------------

messagesRouter.get(
  "/opt-outs",
  requireRole(...LEADERSHIP),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const items = await prisma.guardianOptOut.findMany({ where: { schoolId }, orderBy: { createdAt: "desc" }, take: 500 });
    res.json({ optOuts: items.map((o) => ({ id: o.id, phone: o.phone, note: o.note, createdAt: o.createdAt })) });
  }),
);

const optOutSchema = z.object({ phone: z.string().min(1).max(30), note: z.string().trim().max(200).optional() });

messagesRouter.post(
  "/opt-outs",
  requireRole(...LEADERSHIP),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const input = optOutSchema.parse(req.body);
    const phone = normalizeKenyanPhone(input.phone);
    if (!phone) return res.status(400).json({ error: "Enter a valid Kenyan phone number, such as 0712 345 678" });
    const item = await prisma.guardianOptOut.upsert({
      where: { schoolId_phone: { schoolId, phone } },
      create: { schoolId, phone, note: input.note || null },
      update: { note: input.note || null },
    });
    await audit({ schoolId, userId: req.user!.id, action: "messages.opt_out_add", entity: "GuardianOptOut", entityId: item.id });
    res.status(201).json({ optOut: { id: item.id, phone: item.phone, note: item.note, createdAt: item.createdAt } });
  }),
);

messagesRouter.delete(
  "/opt-outs/:id",
  requireRole(...LEADERSHIP),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const { count } = await prisma.guardianOptOut.deleteMany({ where: { id: req.params.id, schoolId } });
    if (!count) return res.status(404).json({ error: "Not found" });
    await audit({ schoolId, userId: req.user!.id, action: "messages.opt_out_remove", entity: "GuardianOptOut", entityId: req.params.id });
    res.json({ ok: true });
  }),
);

import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { config } from "../config.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/error.js";
import { subscriptionState } from "../services/billing.js";
import { settlePayment } from "../services/billingStore.js";
import { darajaConfigured, stkPush, stkQuery } from "../services/daraja.js";
import { normalizeKenyanPhone } from "../services/messaging.js";

/** An independent teacher's subscription: where it stands, paying for a term, and checking a payment. */
export const billingRouter = Router();

billingRouter.use((req, res, next) => {
  if (req.accountType !== "INDEPENDENT_TEACHER") return res.status(404).json({ error: "Not found" });
  next();
});
billingRouter.use(requireRole("SCHOOL_ADMIN"));

const present = (p: { id: string; amount: number; status: string; phone: string; mpesaReceipt: string | null; resultDesc: string | null; createdAt: Date; paidAt: Date | null; daysGranted: number }) => ({
  id: p.id,
  amount: p.amount,
  status: p.status,
  // Only the last digits, so a shared screen does not show the whole number.
  phoneEnding: p.phone.slice(-3),
  receipt: p.mpesaReceipt,
  note: p.status === "FAILED" ? p.resultDesc : null,
  daysGranted: p.daysGranted,
  createdAt: p.createdAt,
  paidAt: p.paidAt,
});

billingRouter.get(
  "/status",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const [sub, payments] = await Promise.all([
      prisma.subscription.findUnique({ where: { schoolId } }),
      prisma.billingPayment.findMany({ where: { schoolId }, orderBy: { createdAt: "desc" }, take: 10 }),
    ]);
    if (!sub) return res.status(404).json({ error: "No subscription found" });
    const s = subscriptionState(sub);
    res.json({
      state: s.state,
      endsAt: s.endsAt,
      daysLeft: s.daysLeft,
      trialEndsAt: sub.trialEndsAt,
      paidUntil: sub.paidUntil,
      priceKes: config.billing.priceKes,
      termDays: config.billing.termDays,
      paymentsReady: darajaConfigured(),
      phoneEnding: sub.phone.slice(-3),
      payments: payments.map(present),
    });
  }),
);

const payBody = z.object({ phone: z.string().max(30).optional() });

billingRouter.post(
  "/pay",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    if (!darajaConfigured()) return res.status(503).json({ error: "Online payment is not switched on yet. Please try again later." });
    const sub = await prisma.subscription.findUnique({ where: { schoolId } });
    if (!sub) return res.status(404).json({ error: "No subscription found" });
    const body = payBody.parse(req.body ?? {});
    const phone = body.phone ? normalizeKenyanPhone(body.phone) : sub.phone;
    if (!phone) return res.status(400).json({ error: "Enter a valid Safaricom number, such as 0712 345 678" });

    // One prompt at a time: a second tap while the first is on the phone would double-charge.
    const pending = await prisma.billingPayment.findFirst({
      where: { schoolId, status: "PENDING", createdAt: { gt: new Date(Date.now() - 2 * 60 * 1000) } },
    });
    if (pending) return res.status(429).json({ error: "A payment request is already on your phone. Enter your M-Pesa PIN, or wait two minutes and try again." });

    let pushed;
    try {
      pushed = await stkPush({ phone, amount: config.billing.priceKes, reference: "EduTrack", description: "Subscription" });
    } catch (e) {
      console.error("M-Pesa push failed:", (e as Error).message);
      return res.status(502).json({ error: "We could not reach M-Pesa. Please try again in a moment." });
    }
    const payment = await prisma.billingPayment.create({
      data: {
        schoolId,
        userId: req.user!.id,
        phone,
        amount: config.billing.priceKes,
        daysGranted: config.billing.termDays,
        merchantRequestId: pushed.merchantRequestId,
        checkoutRequestId: pushed.checkoutRequestId,
      },
    });
    await audit({ schoolId, userId: req.user!.id, action: "billing.requested", entity: "BillingPayment", entityId: payment.id, metadata: { amount: payment.amount } });
    res.status(201).json({ payment: present(payment) });
  }),
);

/** The page polls this while the teacher enters their PIN. If the callback is late, ask Safaricom directly. */
billingRouter.get(
  "/payments/:id",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    let payment = await prisma.billingPayment.findFirst({ where: { id: req.params.id, schoolId } });
    if (!payment) return res.status(404).json({ error: "Payment not found" });
    const ageMs = Date.now() - payment.createdAt.getTime();
    if (payment.status === "PENDING" && payment.checkoutRequestId && ageMs > 20_000 && darajaConfigured()) {
      try {
        const answer = await stkQuery(payment.checkoutRequestId);
        // 4999 means the customer is still deciding; anything else is the final answer.
        if (answer && answer.resultCode !== 4999) {
          await settlePayment(payment.id, { ...answer, receipt: null, granted: answer.resultCode === 0 });
          payment = (await prisma.billingPayment.findUnique({ where: { id: payment.id } })) ?? payment;
        }
      } catch (e) {
        console.error("M-Pesa status check failed:", (e as Error).message);
      }
    }
    res.json({ payment: present(payment) });
  }),
);

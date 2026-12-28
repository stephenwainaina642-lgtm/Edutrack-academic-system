import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { config } from "../config.js";
import { asyncHandler } from "../middleware/error.js";
import { parseDeliveryReport, secretMatches } from "../services/messaging.js";
import { callbackGrantsAccess, parseStkCallback } from "../services/billing.js";
import { settlePayment } from "../services/billingStore.js";

/**
 * Public callbacks from outside providers. These sit before authentication, so each one is
 * protected by a long secret in its address, and is switched off entirely when no secret is set.
 */
export const webhooksRouter = Router();

// Africa's Talking posts a form (application/x-www-form-urlencoded) when the network answers.
webhooksRouter.post(
  "/sms-delivery/:secret",
  asyncHandler(async (req, res) => {
    const expected = config.messaging.atWebhookSecret;
    // Off, or the wrong secret: look exactly like a route that doesn't exist.
    if (!expected || !secretMatches(req.params.secret, expected)) return res.status(404).end();

    const report = parseDeliveryReport(req.body);
    if (!report) return res.status(400).json({ error: "Not a delivery report" });

    // A delivered message is never taken back to pending by a late, out-of-order report.
    await prisma.messageLog.updateMany({
      where: {
        providerRef: report.providerRef,
        channel: "SMS",
        ...(report.state === "PENDING" ? { deliveryStatus: { not: "DELIVERED" } } : {}),
      },
      data: {
        deliveryStatus: report.state,
        deliveredAt: report.state === "DELIVERED" ? new Date() : null,
        deliveryError: report.error,
      },
    });
    // Always answer 200 for a valid report, even for an id we don't know, so the provider stops retrying.
    res.json({ ok: true });
  }),
);

/**
 * Safaricom posts the result of an M-Pesa prompt here. The address carries a long secret, the
 * checkout id must match a payment we started, and the amount must match what we asked for.
 * Safaricom is always answered "accepted" so it stops retrying.
 */
webhooksRouter.post(
  "/mpesa/:secret",
  asyncHandler(async (req, res) => {
    const expected = config.mpesa.callbackSecret;
    if (!expected || !secretMatches(req.params.secret, expected)) return res.status(404).end();
    const accepted = { ResultCode: 0, ResultDesc: "Accepted" };

    const outcome = parseStkCallback(req.body);
    if (!outcome) return res.status(400).json({ error: "Not an M-Pesa confirmation" });
    const payment = await prisma.billingPayment.findUnique({ where: { checkoutRequestId: outcome.checkoutRequestId } });
    if (!payment) return res.json(accepted);

    const verdict = callbackGrantsAccess(outcome, payment.amount);
    if (!verdict.ok && outcome.resultCode === 0) console.error(`M-Pesa confirmation rejected for payment ${payment.id}: ${verdict.reason}`);
    await settlePayment(payment.id, {
      resultCode: outcome.resultCode,
      resultDesc: verdict.ok ? outcome.resultDesc : verdict.reason,
      receipt: outcome.receipt,
      granted: verdict.ok,
    });
    res.json(accepted);
  }),
);

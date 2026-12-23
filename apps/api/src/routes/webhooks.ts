import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { config } from "../config.js";
import { asyncHandler } from "../middleware/error.js";
import { parseDeliveryReport, secretMatches } from "../services/messaging.js";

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

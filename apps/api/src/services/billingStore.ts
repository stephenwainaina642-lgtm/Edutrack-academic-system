import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { extendPaidUntil } from "./billing.js";

export interface Settlement {
  resultCode: number;
  resultDesc: string;
  /** Present on a callback; a status query does not carry it. */
  receipt: string | null;
  granted: boolean;
}

/**
 * Records how an M-Pesa push ended and, when it succeeded, adds a paid term. It acts on a payment
 * only once: a repeated callback, or a callback racing a status check, finds it already settled.
 */
export async function settlePayment(paymentId: string, s: Settlement): Promise<"SETTLED" | "ALREADY_DONE"> {
  try {
    return await prisma.$transaction(async (tx) => {
      const payment = await tx.billingPayment.findUnique({ where: { id: paymentId } });
      if (!payment) return "ALREADY_DONE";
      const claimed = await tx.billingPayment.updateMany({
        where: { id: paymentId, status: "PENDING" },
        data: {
          status: s.granted ? "SUCCESS" : "FAILED",
          resultCode: s.resultCode,
          resultDesc: s.resultDesc,
          mpesaReceipt: s.granted ? s.receipt : null,
          paidAt: s.granted ? new Date() : null,
        },
      });
      if (claimed.count === 0) return "ALREADY_DONE";
      if (s.granted) {
        const sub = await tx.subscription.findUnique({ where: { schoolId: payment.schoolId } });
        if (sub) {
          await tx.subscription.update({
            where: { schoolId: payment.schoolId },
            data: { paidUntil: extendPaidUntil(sub, payment.daysGranted) },
          });
        }
      }
      await audit({
        schoolId: payment.schoolId,
        userId: payment.userId,
        action: s.granted ? "billing.paid" : "billing.failed",
        entity: "BillingPayment",
        entityId: payment.id,
        metadata: { amount: payment.amount, resultCode: s.resultCode },
      });
      return "SETTLED";
    });
  } catch (e) {
    // The same M-Pesa receipt arriving twice for two different payments must not add time twice.
    if ((e as { code?: string } | null)?.code === "P2002") return "ALREADY_DONE";
    throw e;
  }
}

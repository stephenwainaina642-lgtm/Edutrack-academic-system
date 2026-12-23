import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../middleware/error.js";
import { schoolOf } from "../middleware/auth.js";

/** A person's own notifications. Every query is limited to the signed-in user, never to an id from the client. */
export const notificationsRouter = Router();

notificationsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const where = { schoolId, userId: req.user!.id };
    const [items, unread] = await Promise.all([
      prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.notification.count({ where: { ...where, read: false } }),
    ]);
    res.json({
      unread,
      notifications: items.map((n) => ({ id: n.id, message: n.message, link: n.link, createdAt: n.createdAt, read: n.read })),
    });
  }),
);

const readSchema = z.object({ ids: z.array(z.string()).max(200).optional(), all: z.boolean().optional() });

notificationsRouter.post(
  "/read",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const input = readSchema.parse(req.body ?? {});
    if (!input.all && !input.ids?.length) return res.status(400).json({ error: "Say which notifications to mark as read" });
    const { count } = await prisma.notification.updateMany({
      where: { schoolId, userId: req.user!.id, read: false, ...(input.all ? {} : { id: { in: input.ids } }) },
      data: { read: true },
    });
    res.json({ marked: count });
  }),
);

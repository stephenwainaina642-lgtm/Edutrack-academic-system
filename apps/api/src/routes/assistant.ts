import { Router } from "express";
import { z } from "zod";
import { config } from "../config.js";
import { audit } from "../lib/audit.js";
import { prisma } from "../lib/prisma.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { callModel } from "../services/assistant/anthropic.js";
import { runAssistant, validateMessages } from "../services/assistant/chat.js";
import { runTool } from "../services/assistant/tools.js";
import { ACADEMIC_OFFICE } from "../services/permissions.js";

/** The school assistant: answers questions about this school's own data. Leadership and the academic office only. */
export const assistantRouter = Router();
assistantRouter.use(requireRole(...ACADEMIC_OFFICE));

const SUGGESTIONS = [
  "Give me a briefing on our latest results.",
  "Which learners need the most support, and what is holding them back?",
  "How do girls and boys compare across our classes?",
  "Which subjects should we focus on next term, and what should we do?",
  "Are any examinations behind on marks entry?",
];

assistantRouter.get("/status", (_req, res) => {
  res.json({ configured: Boolean(config.assistant.apiKey), suggestions: SUGGESTIONS });
});

// Each question can trigger several model calls, so limit how often one person can ask.
const recent = new Map<string, number[]>();
function tooBusy(userId: string): boolean {
  const now = Date.now();
  const hits = (recent.get(userId) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  if (hits.length >= 20) {
    recent.set(userId, hits);
    return true;
  }
  recent.set(userId, [...hits, now]);
  return false;
}

const chatSchema = z.object({ messages: z.unknown() });

assistantRouter.post(
  "/chat",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    if (!config.assistant.apiKey) {
      return res.status(503).json({ error: "The assistant is not switched on yet. EduTrack needs to add its connection key first.", code: "ASSISTANT_NOT_CONFIGURED" });
    }
    const parsed = validateMessages(chatSchema.parse(req.body).messages);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    if (tooBusy(req.user!.id)) return res.status(429).json({ error: "You have asked a lot of questions in a short time. Please wait a few minutes." });

    const [school, user] = await Promise.all([
      prisma.school.findUnique({ where: { id: schoolId }, select: { name: true, curriculum: true } }),
      prisma.user.findUnique({ where: { id: req.user!.id }, select: { firstName: true, lastName: true } }),
    ]);
    if (!school || !user) return res.status(404).json({ error: "School not found" });

    try {
      const result = await runAssistant(
        {
          schoolName: school.name,
          curriculum: school.curriculum,
          role: req.user!.role,
          userName: `${user.firstName} ${user.lastName}`,
          today: new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
        },
        parsed.messages,
        { callModel, runTool: (name, input) => runTool(schoolId, name, input) },
      );
      const question = parsed.messages[parsed.messages.length - 1].content;
      await audit({ schoolId, userId: req.user!.id, action: "assistant.ask", entity: "Assistant", metadata: { question: question.slice(0, 300), tools: result.toolsUsed } });
      res.json(result);
    } catch (e) {
      console.error("assistant failed", e);
      res.status(502).json({ error: "The assistant could not answer just now. Please try again in a moment." });
    }
  }),
);

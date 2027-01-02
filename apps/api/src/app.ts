import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config.js";
import { authenticate } from "./middleware/auth.js";
import { moduleGate } from "./middleware/modules.js";
import { analyticsRouter } from "./routes/analytics.js";
import { boardingRouter } from "./routes/boarding.js";
import { assistantRouter } from "./routes/assistant.js";
import { setupRouter } from "./routes/setup.js";
import { errorHandler } from "./middleware/error.js";
import { authRouter } from "./routes/auth.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { inviteAdminRouter, publicInviteRouter } from "./routes/invites.js";
import { examsRouter } from "./routes/exams.js";
import { feesRouter } from "./routes/fees.js";
import { formsRouter } from "./routes/forms.js";
import { platformRouter } from "./routes/platform.js";
import { marksRouter } from "./routes/marks.js";
import { messagesRouter } from "./routes/messages.js";
import { notificationsRouter } from "./routes/notifications.js";
import { webhooksRouter } from "./routes/webhooks.js";
import { reportsRouter } from "./routes/reports.js";
import { studentsRouter } from "./routes/students.js";
import { timetableRouter } from "./routes/timetable.js";
import { billingRouter } from "./routes/billing.js";
import { planRouter } from "./routes/plan.js";
import { teachingRouter } from "./routes/teaching.js";
import { teacherSignupRouter } from "./routes/teacherSignup.js";
import { subscriptionGate } from "./middleware/subscription.js";
import { mountWeb } from "./staticWeb.js";

export function createApp() {
  const app = express();
  // Behind the reverse proxy (Caddy) there is one hop; trust it so the real client address is seen.
  if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
  app.use("/api", helmet());
  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: "2mb" }));
  // Africa's Talking delivery reports arrive as a small form post.
  app.use(express.urlencoded({ extended: false, limit: "20kb" }));

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth", authRouter);
  app.use("/api/invite", publicInviteRouter);
  app.use("/api/webhooks", webhooksRouter);
  app.use("/api/public", teacherSignupRouter);

  app.use("/api", authenticate);
  app.use("/api", moduleGate);
  app.use("/api", subscriptionGate);
  app.use("/api/billing", billingRouter);
  app.use("/api/plan", planRouter);
  app.use("/api/teaching", teachingRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/students", studentsRouter);
  app.use("/api/exams", examsRouter);
  app.use("/api/forms", formsRouter);
  app.use("/api/marks", marksRouter);
  app.use("/api/reports", reportsRouter);
  app.use("/api/setup", setupRouter);
  app.use("/api/invites", inviteAdminRouter);
  app.use("/api/analytics", analyticsRouter);
  app.use("/api/messages", messagesRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/assistant", assistantRouter);
  app.use("/api/timetable", timetableRouter);
  app.use("/api/fees", feesRouter);
  app.use("/api/boarding", boardingRouter);
  app.use("/api/platform", platformRouter);

  // When WEB_DIST points at the built web app, this one server hosts both (see DEPLOYMENT.md, Render).
  if (config.webDist) mountWeb(app, config.webDist);

  app.use(errorHandler);
  return app;
}

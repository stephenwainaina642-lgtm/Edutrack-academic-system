import "dotenv/config";
import { productionProblems } from "./configCheck.js";
import { readBillingSettings } from "./services/billing.js";

// On Render the public address is provided automatically as RENDER_EXTERNAL_URL.
const publicOrigin = process.env.CORS_ORIGIN || process.env.RENDER_EXTERNAL_URL;
const problems = productionProblems({ ...process.env, CORS_ORIGIN: publicOrigin });
if (problems.length > 0) {
  throw new Error(`EduTrack will not start with these settings:\n - ${problems.join("\n - ")}`);
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.PORT || 4000),
  corsOrigin: publicOrigin || "http://localhost:5173",
  // Folder holding the built web app. Set only when this server should also host the web pages.
  webDist: process.env.WEB_DIST || "",
  jwtSecret: required("JWT_SECRET"),
  jwtExpiresIn: "8h",
  // School assistant. Without a key the assistant page explains that it is not switched on yet.
  assistant: {
    apiKey: process.env.ANTHROPIC_API_KEY ?? "",
    model: process.env.ASSISTANT_MODEL || "claude-sonnet-5-5",
  },
  // Guardian messaging. Leave these unset and messages are recorded as dry runs, not delivered.
  messaging: {
    atUsername: process.env.AT_USERNAME ?? "",
    atApiKey: process.env.AT_API_KEY ?? "",
    atSenderId: process.env.AT_SENDER_ID ?? "",
    atSandbox: (process.env.AT_USERNAME ?? "") === "sandbox",
    // Shared secret in the delivery-report URL. Without it the callback is switched off.
    atWebhookSecret: process.env.AT_WEBHOOK_SECRET ?? "",
    smtpHost: process.env.SMTP_HOST ?? "",
    smtpPort: Number(process.env.SMTP_PORT || 587),
    smtpUser: process.env.SMTP_USER ?? "",
    smtpPass: process.env.SMTP_PASS ?? "",
    mailFrom: process.env.MAIL_FROM ?? "",
  },
  // Independent teachers: free trial length, days per paid term and the price of a term.
  billing: readBillingSettings(process.env),
  // M-Pesa Daraja STK push. Leave unset and teachers see that payments are not switched on yet.
  mpesa: {
    env: process.env.MPESA_ENV === "production" ? ("production" as const) : ("sandbox" as const),
    consumerKey: process.env.MPESA_CONSUMER_KEY ?? "",
    consumerSecret: process.env.MPESA_CONSUMER_SECRET ?? "",
    shortcode: process.env.MPESA_SHORTCODE ?? "",
    passkey: process.env.MPESA_PASSKEY ?? "",
    // Paybill, or BuyGoodsOnline for a till number (then also set MPESA_PARTY_B to the till).
    transactionType: process.env.MPESA_TRANSACTION_TYPE === "CustomerBuyGoodsOnline" ? "CustomerBuyGoodsOnline" : "CustomerPayBillOnline",
    partyB: process.env.MPESA_PARTY_B ?? "",
    // Long random string in the callback address; without it the callback is switched off.
    callbackSecret: process.env.MPESA_CALLBACK_SECRET ?? "",
  },
};

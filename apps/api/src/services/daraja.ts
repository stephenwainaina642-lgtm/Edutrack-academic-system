import { config } from "../config.js";
import { darajaPhone, stkPassword, stkTimestamp } from "./billing.js";

/** Calls to Safaricom's Daraja API. Not unit tested: it needs real credentials and network. */

const BASE = () => (config.mpesa.env === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke");

export function darajaConfigured(): boolean {
  const m = config.mpesa;
  return Boolean(config.billing.priceKes > 0 && m.consumerKey && m.consumerSecret && m.shortcode && m.passkey && m.callbackSecret && callbackUrl());
}

export function callbackUrl(): string {
  const origin = config.corsOrigin;
  // Safaricom only calls public https addresses.
  if (!origin.startsWith("https://") || !config.mpesa.callbackSecret) return "";
  return `${origin.replace(/\/$/, "")}/api/webhooks/mpesa/${config.mpesa.callbackSecret}`;
}

let cached: { token: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.expires > Date.now() + 30_000) return cached.token;
  const basic = Buffer.from(`${config.mpesa.consumerKey}:${config.mpesa.consumerSecret}`).toString("base64");
  const res = await fetch(`${BASE()}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${basic}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Daraja sign-in failed (${res.status})`);
  const json = (await res.json()) as { access_token?: string; expires_in?: string };
  if (!json.access_token) throw new Error("Daraja sign-in returned no token");
  cached = { token: json.access_token, expires: Date.now() + Number(json.expires_in || 3000) * 1000 };
  return cached.token;
}

async function post(path: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${BASE()}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok && !json.errorMessage && !json.ResponseDescription) throw new Error(`Daraja request failed (${res.status})`);
  return json;
}

export async function stkPush(input: { phone: string; amount: number; reference: string; description: string }) {
  const m = config.mpesa;
  const timestamp = stkTimestamp();
  const json = await post("/mpesa/stkpush/v1/processrequest", {
    BusinessShortCode: m.shortcode,
    Password: stkPassword(m.shortcode, m.passkey, timestamp),
    Timestamp: timestamp,
    TransactionType: m.transactionType,
    Amount: input.amount,
    PartyA: darajaPhone(input.phone),
    PartyB: m.partyB || m.shortcode,
    PhoneNumber: darajaPhone(input.phone),
    CallBackURL: callbackUrl(),
    AccountReference: input.reference.slice(0, 12),
    TransactionDesc: input.description.slice(0, 13),
  });
  if (String(json.ResponseCode) !== "0" || typeof json.CheckoutRequestID !== "string" || typeof json.MerchantRequestID !== "string") {
    throw new Error(`M-Pesa did not accept the request: ${String(json.errorMessage ?? json.ResponseDescription ?? "unknown")}`.slice(0, 200));
  }
  return { checkoutRequestId: json.CheckoutRequestID, merchantRequestId: json.MerchantRequestID };
}

/** Asks Safaricom how a push ended, for the case where the callback never reached us. */
export async function stkQuery(checkoutRequestId: string): Promise<{ resultCode: number; resultDesc: string } | null> {
  const m = config.mpesa;
  const timestamp = stkTimestamp();
  const json = await post("/mpesa/stkpushquery/v1/query", {
    BusinessShortCode: m.shortcode,
    Password: stkPassword(m.shortcode, m.passkey, timestamp),
    Timestamp: timestamp,
    CheckoutRequestID: checkoutRequestId,
  });
  if (json.ResultCode === undefined) return null; // still being processed, or an error answer
  const code = Number(json.ResultCode);
  return Number.isFinite(code) ? { resultCode: code, resultDesc: String(json.ResultDesc ?? "").slice(0, 200) } : null;
}

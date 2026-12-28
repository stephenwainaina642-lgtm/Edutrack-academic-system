import { describe, expect, it } from "vitest";
import {
  blocksRequest,
  callbackGrantsAccess,
  darajaPhone,
  extendPaidUntil,
  parseStkCallback,
  readBillingSettings,
  stkPassword,
  stkTimestamp,
  subscriptionState,
} from "./billing.js";

const day = 24 * 60 * 60 * 1000;
const now = new Date("2026-03-10T09:00:00Z");
const at = (d: number) => new Date(now.getTime() + d * day);

describe("subscriptionState", () => {
  it("is a trial until the trial ends", () => {
    const r = subscriptionState({ trialEndsAt: at(5), paidUntil: null }, now);
    expect(r.state).toBe("TRIAL");
    expect(r.daysLeft).toBe(5);
  });
  it("is active while paid time remains, even after the trial", () => {
    const r = subscriptionState({ trialEndsAt: at(-20), paidUntil: at(30) }, now);
    expect(r.state).toBe("ACTIVE");
    expect(r.daysLeft).toBe(30);
  });
  it("is expired when both have passed", () => {
    const r = subscriptionState({ trialEndsAt: at(-20), paidUntil: at(-1) }, now);
    expect(r.state).toBe("EXPIRED");
    expect(r.daysLeft).toBe(0);
  });
  it("is expired with no payment once the trial has passed", () => {
    expect(subscriptionState({ trialEndsAt: at(-1), paidUntil: null }, now).state).toBe("EXPIRED");
  });
});

describe("extendPaidUntil", () => {
  it("starts a term from today when nothing is left", () => {
    expect(extendPaidUntil({ trialEndsAt: at(-30), paidUntil: null }, 90, now)).toEqual(at(90));
  });
  it("keeps the unused trial", () => {
    expect(extendPaidUntil({ trialEndsAt: at(6), paidUntil: null }, 90, now)).toEqual(at(96));
  });
  it("stacks on top of an earlier payment", () => {
    expect(extendPaidUntil({ trialEndsAt: at(-30), paidUntil: at(40) }, 90, now)).toEqual(at(130));
  });
});

describe("blocksRequest", () => {
  it("only blocks changes once expired", () => {
    expect(blocksRequest("POST", "EXPIRED")).toBe(true);
    expect(blocksRequest("PATCH", "EXPIRED")).toBe(true);
    expect(blocksRequest("DELETE", "EXPIRED")).toBe(true);
    expect(blocksRequest("GET", "EXPIRED")).toBe(false);
    expect(blocksRequest("post", "TRIAL")).toBe(false);
    expect(blocksRequest("POST", "ACTIVE")).toBe(false);
  });
});

describe("readBillingSettings", () => {
  it("uses safe defaults and leaves the price off until set", () => {
    expect(readBillingSettings({})).toEqual({ trialDays: 14, termDays: 90, priceKes: 0 });
  });
  it("reads valid values and ignores nonsense", () => {
    expect(readBillingSettings({ TEACHER_TRIAL_DAYS: "7", TEACHER_TERM_DAYS: "100", TEACHER_TERM_PRICE_KES: "500" })).toEqual({ trialDays: 7, termDays: 100, priceKes: 500 });
    expect(readBillingSettings({ TEACHER_TRIAL_DAYS: "abc", TEACHER_TERM_PRICE_KES: "-5" })).toEqual({ trialDays: 14, termDays: 90, priceKes: 0 });
  });
});

describe("Daraja helpers", () => {
  it("formats the timestamp in Nairobi time", () => {
    expect(stkTimestamp(new Date("2026-03-10T21:30:05Z"))).toBe("20260311003005");
  });
  it("builds the password the way Daraja documents it", () => {
    expect(stkPassword("174379", "pass", "20260311003005")).toBe(Buffer.from("174379pass20260311003005").toString("base64"));
  });
  it("drops the plus from the phone number", () => {
    expect(darajaPhone("+254712345678")).toBe("254712345678");
  });
});

const success = {
  Body: {
    stkCallback: {
      MerchantRequestID: "29115-34620561-1",
      CheckoutRequestID: "ws_CO_191220191020363925",
      ResultCode: 0,
      ResultDesc: "The service request is processed successfully.",
      CallbackMetadata: {
        Item: [
          { Name: "Amount", Value: 500 },
          { Name: "MpesaReceiptNumber", Value: "NLJ7RT61SV" },
          { Name: "TransactionDate", Value: 20191219102115 },
          { Name: "PhoneNumber", Value: 254712345678 },
        ],
      },
    },
  },
};

describe("parseStkCallback", () => {
  it("reads a successful callback", () => {
    const r = parseStkCallback(success)!;
    expect(r.checkoutRequestId).toBe("ws_CO_191220191020363925");
    expect(r.amount).toBe(500);
    expect(r.receipt).toBe("NLJ7RT61SV");
    expect(r.phone).toBe("254712345678");
  });
  it("reads a cancelled payment, which has no metadata", () => {
    const r = parseStkCallback({ Body: { stkCallback: { MerchantRequestID: "m", CheckoutRequestID: "c", ResultCode: 1032, ResultDesc: "Request cancelled by user" } } })!;
    expect(r.resultCode).toBe(1032);
    expect(r.receipt).toBeNull();
  });
  it("rejects anything else", () => {
    expect(parseStkCallback(null)).toBeNull();
    expect(parseStkCallback({})).toBeNull();
    expect(parseStkCallback({ Body: { stkCallback: { ResultCode: 0 } } })).toBeNull();
  });
  it("ignores a receipt that does not look like one", () => {
    const bad = structuredClone(success);
    bad.Body.stkCallback.CallbackMetadata.Item[1].Value = "<script>";
    expect(parseStkCallback(bad)!.receipt).toBeNull();
  });
});

describe("callbackGrantsAccess", () => {
  it("grants only for a completed payment of the exact amount with a receipt", () => {
    const ok = parseStkCallback(success)!;
    expect(callbackGrantsAccess(ok, 500)).toEqual({ ok: true });
    expect(callbackGrantsAccess(ok, 600).ok).toBe(false);
    expect(callbackGrantsAccess({ ...ok, receipt: null }, 500).ok).toBe(false);
    expect(callbackGrantsAccess({ ...ok, resultCode: 1032, resultDesc: "Request cancelled by user" }, 500)).toEqual({ ok: false, reason: "Request cancelled by user" });
  });
});

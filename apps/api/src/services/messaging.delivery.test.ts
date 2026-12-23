import { describe, expect, it } from "vitest";
import { parseDeliveryReport, secretMatches } from "./messaging.js";

describe("parseDeliveryReport", () => {
  it("reads a delivered report", () => {
    expect(parseDeliveryReport({ id: "ATXid_1", status: "Success", phoneNumber: "+254700000000" })).toEqual({
      providerRef: "ATXid_1",
      state: "DELIVERED",
      error: null,
    });
  });

  it("treats in-transit states as pending", () => {
    for (const status of ["Sent", "Submitted", "Buffered", "sent"]) {
      expect(parseDeliveryReport({ id: "x", status })?.state).toBe("PENDING");
    }
  });

  it("treats everything else as a failure and keeps the network's reason", () => {
    expect(parseDeliveryReport({ id: "x", status: "Failed", failureReason: "InsufficientCredit" })).toEqual({
      providerRef: "x",
      state: "FAILED",
      error: "InsufficientCredit",
    });
    expect(parseDeliveryReport({ id: "x", status: "Rejected" })?.error).toBe("Network reported rejected");
  });

  it("ignores bodies that are not delivery reports", () => {
    expect(parseDeliveryReport(null)).toBeNull();
    expect(parseDeliveryReport({})).toBeNull();
    expect(parseDeliveryReport({ id: "x" })).toBeNull();
    expect(parseDeliveryReport({ status: "Success" })).toBeNull();
    expect(parseDeliveryReport({ id: 5, status: "Success" })).toBeNull();
    expect(parseDeliveryReport({ id: "x".repeat(200), status: "Success" })).toBeNull();
  });

  it("cuts a very long failure reason", () => {
    const r = parseDeliveryReport({ id: "x", status: "Failed", failureReason: "a".repeat(500) });
    expect(r?.error?.length).toBe(200);
  });
});

describe("secretMatches", () => {
  it("accepts only the exact secret", () => {
    expect(secretMatches("s3cret", "s3cret")).toBe(true);
    expect(secretMatches("s3cre", "s3cret")).toBe(false);
    expect(secretMatches("S3CRET", "s3cret")).toBe(false);
  });

  it("refuses everything when no secret is configured", () => {
    expect(secretMatches("", "")).toBe(false);
    expect(secretMatches("anything", "")).toBe(false);
  });

  it("refuses non-string input", () => {
    expect(secretMatches(undefined, "s3cret")).toBe(false);
    expect(secretMatches(["s3cret"], "s3cret")).toBe(false);
  });
});

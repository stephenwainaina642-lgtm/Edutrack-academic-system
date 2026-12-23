import { describe, expect, it } from "vitest";
import { deliveryView, safeLink, timeAgo } from "./notifications";

describe("safeLink", () => {
  it("allows in-app paths", () => {
    expect(safeLink("/boarding")).toBe("/boarding");
    expect(safeLink("/reports?id=3")).toBe("/reports?id=3");
  });
  it("refuses anything that leaves the app", () => {
    expect(safeLink("https://evil.example")).toBeNull();
    expect(safeLink("//evil.example")).toBeNull();
    expect(safeLink("javascript:alert(1)")).toBeNull();
    expect(safeLink("/\\evil.example")).toBeNull();
    expect(safeLink("")).toBeNull();
    expect(safeLink(null)).toBeNull();
  });
});

describe("timeAgo", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  it("describes recent times in plain words", () => {
    expect(timeAgo("2026-12-23T11:59:40Z", now)).toBe("Just now");
    expect(timeAgo("2026-12-23T11:55:00Z", now)).toBe("5 min ago");
    expect(timeAgo("2026-12-23T11:00:00Z", now)).toBe("1 hour ago");
    expect(timeAgo("2026-12-23T07:00:00Z", now)).toBe("5 hours ago");
    expect(timeAgo("2026-12-22T09:00:00Z", now)).toBe("Yesterday");
    expect(timeAgo("2026-12-20T12:00:00Z", now)).toBe("3 days ago");
  });
  it("falls back to a date for older items and tolerates bad input", () => {
    expect(timeAgo("2026-11-02T12:00:00Z", now)).toMatch(/2 Nov 2026/);
    expect(timeAgo("not a date", now)).toBe("");
  });
});

describe("deliveryView", () => {
  it("shows what the network reported for an SMS", () => {
    expect(deliveryView({ channel: "SMS", status: "SENT", deliveryStatus: "DELIVERED" }).label).toBe("Delivered");
    expect(deliveryView({ channel: "SMS", status: "SENT", deliveryStatus: "FAILED" }).tone).toBe("bad");
    expect(deliveryView({ channel: "SMS", status: "SENT", deliveryStatus: "PENDING" }).tone).toBe("warn");
    expect(deliveryView({ channel: "SMS", status: "SENT", deliveryStatus: null }).tone).toBe("warn");
  });
  it("does not ask email for a network report", () => {
    expect(deliveryView({ channel: "EMAIL", status: "SENT", deliveryStatus: null })).toEqual({ label: "Sent", tone: "ok" });
  });
  it("handles messages that never left", () => {
    expect(deliveryView({ channel: "SMS", status: "OPTED_OUT", deliveryStatus: null }).label).toBe("Guardian opted out");
    expect(deliveryView({ channel: "SMS", status: "FAILED", deliveryStatus: null }).tone).toBe("bad");
    expect(deliveryView({ channel: "SMS", status: "DRY_RUN", deliveryStatus: null }).label).toBe("Recorded only");
  });
});

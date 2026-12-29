import express from "express";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mountWeb } from "./staticWeb.js";

let server: import("node:http").Server;
let base = "";

beforeAll(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "edutrack-web-"));
  mkdirSync(path.join(dir, "assets"));
  writeFileSync(path.join(dir, "index.html"), '<!doctype html><div id="root"></div>');
  writeFileSync(path.join(dir, "assets", "app-abc123.js"), "console.log(1)");
  writeFileSync(path.join(dir, "favicon.svg"), "<svg/>");
  const app = express();
  app.get("/api/ping", (_req, res) => res.json({ pong: true }));
  expect(mountWeb(app, dir)).toBe(true);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

describe("mountWeb", () => {
  it("serves the page at the root and for the app's own routes", async () => {
    for (const p of ["/", "/login", "/students/123/record"]) {
      const r = await fetch(base + p);
      expect(r.status).toBe(200);
      expect(await r.text()).toContain('id="root"');
      expect(r.headers.get("cache-control")).toBe("no-cache");
    }
  });

  it("caches fingerprinted assets for a long time", async () => {
    const r = await fetch(base + "/assets/app-abc123.js");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("immutable");
    expect(r.headers.get("cache-control")).toContain("max-age=31536000");
  });

  it("answers a missing asset or API path with 404, never with the page", async () => {
    expect((await fetch(base + "/assets/missing.js")).status).toBe(404);
    expect((await fetch(base + "/api/nothing-here")).status).toBe(404);
    const ok = await fetch(base + "/api/ping");
    expect(await ok.json()).toEqual({ pong: true });
  });

  it("serves files in the web root and does not advertise the framework", async () => {
    const r = await fetch(base + "/favicon.svg");
    expect(r.status).toBe(200);
    expect(r.headers.get("x-powered-by")).toBeNull();
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("does nothing when the folder has no built app", () => {
    expect(mountWeb(express(), path.join(tmpdir(), "edutrack-no-such-folder"))).toBe(false);
  });
});

describe("page policy", () => {
  it("allows only this site's own scripts and forbids framing", async () => {
    const { PAGE_POLICY } = await import("./staticWeb.js");
    expect(PAGE_POLICY).toContain("script-src 'self'");
    expect(PAGE_POLICY).not.toContain("unsafe-eval");
    expect(PAGE_POLICY).toContain("frame-ancestors 'none'");
  });
});

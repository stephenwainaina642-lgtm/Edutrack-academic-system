import express, { type Express } from "express";
import helmet from "helmet";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Serves the built web app from the same server as the API, so one service can host everything
 * (used on Render). Does nothing and returns false when the folder has no index.html.
 *
 * The page carries a Content-Security-Policy in report-only mode: browsers note anything it would
 * have blocked in the developer console without blocking it. Once every screen has been opened with
 * no warnings, change CSP_MODE to "enforce" to switch it on. The other helmet protections stay on.
 */
export const PAGE_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  // The pages set some styles inline.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function mountWeb(app: Express, dir: string): boolean {
  const root = path.resolve(dir);
  if (!existsSync(path.join(root, "index.html"))) return false;

  app.use(helmet({ contentSecurityPolicy: false }));
  const header = process.env.CSP_MODE === "enforce" ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only";
  app.use((_req, res, next) => {
    res.setHeader(header, PAGE_POLICY);
    next();
  });
  // Built files have fingerprinted names, so they can be cached for a year.
  app.use("/assets", express.static(path.join(root, "assets"), { immutable: true, maxAge: "1y", index: false }));
  app.use(express.static(root, { index: false, maxAge: 0 }));
  // Any other page address belongs to the app's own router. API and asset paths are never answered with the page.
  app.get(/^\/(?!api(\/|$)|assets\/).*/, (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(root, "index.html"));
  });
  return true;
}

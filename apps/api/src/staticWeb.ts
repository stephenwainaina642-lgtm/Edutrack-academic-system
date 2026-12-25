import express, { type Express } from "express";
import helmet from "helmet";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Serves the built web app from the same server as the API, so one service can host everything
 * (used on Render). Does nothing and returns false when the folder has no index.html.
 *
 * The page itself carries no Content-Security-Policy yet: it needs testing against every screen
 * before it can be switched on safely. The other helmet protections stay on.
 */
export function mountWeb(app: Express, dir: string): boolean {
  const root = path.resolve(dir);
  if (!existsSync(path.join(root, "index.html"))) return false;

  app.use(helmet({ contentSecurityPolicy: false }));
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

import { describe, expect, it } from "vitest";
import { productionProblems } from "./configCheck.js";

const good = {
  NODE_ENV: "production",
  JWT_SECRET: "k3Jd8sLw0pQzVb7nXr2TfYh9UaMc4EeGi6OoRt1WyZu5BvNx",
  CORS_ORIGIN: "https://app.example.com",
  TRUST_PROXY: "1",
  DATABASE_URL: "postgresql://edutrack:Zx9mQ2vLw8@db:5432/edutrack",
};

describe("productionProblems", () => {
  it("accepts a sound production setup", () => {
    expect(productionProblems(good)).toEqual([]);
  });

  it("checks nothing outside production, so development and tests are unaffected", () => {
    expect(productionProblems({ NODE_ENV: "development" })).toEqual([]);
    expect(productionProblems({})).toEqual([]);
  });

  it("rejects a short or placeholder secret", () => {
    expect(productionProblems({ ...good, JWT_SECRET: "short" })[0]).toMatch(/JWT_SECRET/);
    expect(productionProblems({ ...good, JWT_SECRET: "change-me-to-a-long-random-string-please-ok" })[0]).toMatch(/example value/);
  });

  it("requires a public https address for CORS", () => {
    expect(productionProblems({ ...good, CORS_ORIGIN: "" })[0]).toMatch(/CORS_ORIGIN must be set/);
    expect(productionProblems({ ...good, CORS_ORIGIN: "http://localhost:5173" })[0]).toMatch(/localhost/);
    expect(productionProblems({ ...good, CORS_ORIGIN: "http://app.example.com" })[0]).toMatch(/https/);
  });

  it("refuses the demo seed flag and the development database password", () => {
    expect(productionProblems({ ...good, ALLOW_DEMO_SEED: "yes" })[0]).toMatch(/ALLOW_DEMO_SEED/);
    expect(productionProblems({ ...good, DATABASE_URL: "postgresql://edutrack:edutrack@db:5432/edutrack" })[0]).toMatch(/development password/);
    expect(productionProblems({ ...good, DATABASE_URL: "" })[0]).toMatch(/DATABASE_URL/);
  });

  it("reports every problem at once", () => {
    expect(productionProblems({ NODE_ENV: "production" }).length).toBeGreaterThanOrEqual(3);
  });
});

describe("proxy setting", () => {
  it("must be stated in production, as 1 or 0", () => {
    const { TRUST_PROXY: _omit, ...without } = good;
    expect(productionProblems(without).some((p) => p.includes("TRUST_PROXY"))).toBe(true);
    expect(productionProblems({ ...good, TRUST_PROXY: "0" })).toEqual([]);
    expect(productionProblems({ ...good, TRUST_PROXY: "yes" }).some((p) => p.includes("TRUST_PROXY"))).toBe(true);
  });
});

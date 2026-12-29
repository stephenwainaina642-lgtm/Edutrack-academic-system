/**
 * Refuses to start a production server with settings that would be unsafe or silently wrong.
 * Pure (takes the environment as an argument) so it can be tested.
 */

const PLACEHOLDERS = ["change-me", "changeme", "secret", "replace", "example", "your-", "long-random"];

export function productionProblems(env: Record<string, string | undefined>): string[] {
  if (env.NODE_ENV !== "production") return [];
  const problems: string[] = [];

  const secret = env.JWT_SECRET ?? "";
  if (secret.length < 32) problems.push("JWT_SECRET must be at least 32 characters. Generate one with: openssl rand -base64 48");
  else if (PLACEHOLDERS.some((p) => secret.toLowerCase().includes(p))) problems.push("JWT_SECRET still looks like the example value. Generate a fresh one with: openssl rand -base64 48");

  const origin = env.CORS_ORIGIN ?? "";
  if (!origin) problems.push("CORS_ORIGIN must be set to the address people open EduTrack at, for example https://app.example.com");
  else if (/localhost|127\.0\.0\.1/.test(origin)) problems.push("CORS_ORIGIN points at localhost. Set it to your public address.");
  else if (!/^https:\/\//.test(origin)) problems.push("CORS_ORIGIN must start with https:// in production.");

  // Behind a proxy (Render, Caddy) every visitor looks like the proxy unless it is trusted, so the sign-in
  // limits would lock everyone out together. Say which it is: 1 behind a proxy, 0 for none.
  if (env.TRUST_PROXY !== "1" && env.TRUST_PROXY !== "0") problems.push('TRUST_PROXY must be set: "1" when a proxy such as Render or Caddy sits in front of EduTrack, otherwise "0".');

  if (env.ALLOW_DEMO_SEED === "yes") problems.push("ALLOW_DEMO_SEED=yes would load public demo accounts. Remove it in production.");

  const dbUrl = env.DATABASE_URL ?? "";
  if (!dbUrl) problems.push("DATABASE_URL is not set.");
  else if (/\/\/edutrack:edutrack@/.test(dbUrl)) problems.push("DATABASE_URL uses the development password. Set a strong database password.");

  return problems;
}

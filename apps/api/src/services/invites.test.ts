import { describe, expect, it } from "vitest";
import { expiryFrom, hashToken, inviteStatus, newInviteToken, passwordProblem, roleFromLabel } from "./invites.js";

describe("invite tokens", () => {
  it("makes long, unique secrets and stores only their hash", () => {
    const a = newInviteToken();
    const b = newInviteToken();
    expect(a.token.length).toBeGreaterThanOrEqual(43);
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(hashToken(a.token));
    expect(a.hash).not.toContain(a.token);
    expect(a.hash).toHaveLength(64);
  });
  it("uses only characters that are safe in a link", () => {
    expect(newInviteToken().token).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe("inviteStatus", () => {
  const now = new Date("2026-03-01T10:00:00Z");
  const base = { usedAt: null, revokedAt: null, expiresAt: new Date("2026-03-05T10:00:00Z") };
  it("is pending until used, revoked or expired", () => {
    expect(inviteStatus(base, now)).toBe("PENDING");
    expect(inviteStatus({ ...base, usedAt: now }, now)).toBe("USED");
    expect(inviteStatus({ ...base, revokedAt: now }, now)).toBe("REVOKED");
    expect(inviteStatus({ ...base, expiresAt: new Date("2026-03-01T10:00:00Z") }, now)).toBe("EXPIRED");
  });
  it("treats a used invite as used even if it has also expired", () => {
    expect(inviteStatus({ ...base, usedAt: now, expiresAt: new Date("2026-01-01") }, now)).toBe("USED");
  });
  it("expires seven days out", () => {
    expect(expiryFrom(now).toISOString()).toBe("2026-03-08T10:00:00.000Z");
  });
});

describe("passwordProblem", () => {
  it("applies the same rule as a password change", () => {
    expect(passwordProblem("short1")).toMatch(/8 characters/);
    expect(passwordProblem("12345678")).toMatch(/letter/);
    expect(passwordProblem("abcdefgh")).toMatch(/number/);
    expect(passwordProblem("goodpass1")).toBeNull();
  });
});

describe("roleFromLabel", () => {
  it("understands the role names EduTrack uses", () => {
    expect(roleFromLabel("TEACHER")).toBe("TEACHER");
    expect(roleFromLabel("DIRECTOR_OF_STUDIES")).toBe("DIRECTOR_OF_STUDIES");
    expect(roleFromLabel("Exam Officer")).toBe("EXAM_OFFICER");
  });

  it("understands everyday names a school would type", () => {
    expect(roleFromLabel("Head of Department")).toBe("HOD");
    expect(roleFromLabel("HOD")).toBe("HOD");
    expect(roleFromLabel("Deputy Headteacher")).toBe("DEPUTY_PRINCIPAL");
    expect(roleFromLabel("Head teacher")).toBe("PRINCIPAL");
    expect(roleFromLabel(" headmaster ")).toBe("PRINCIPAL");
    expect(roleFromLabel("DOS")).toBe("DIRECTOR_OF_STUDIES");
    expect(roleFromLabel("Examination officer")).toBe("EXAM_OFFICER");
    expect(roleFromLabel("class-teacher")).toBe("TEACHER");
  });

  it("treats an empty cell as a teacher", () => {
    expect(roleFromLabel("")).toBe("TEACHER");
    expect(roleFromLabel("   ")).toBe("TEACHER");
    expect(roleFromLabel(null)).toBe("TEACHER");
    expect(roleFromLabel(undefined)).toBe("TEACHER");
  });

  it("never guesses: unknown words and the platform role are refused", () => {
    expect(roleFromLabel("Cook")).toBeNull();
    expect(roleFromLabel("Super admin")).toBeNull();
    expect(roleFromLabel("SUPER_ADMIN")).toBeNull();
    expect(roleFromLabel("teacher assistant")).toBeNull();
  });
});

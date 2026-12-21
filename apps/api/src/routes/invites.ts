import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { AttemptLimiter } from "../lib/rateLimit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf, signToken, type Role } from "../middleware/auth.js";
import { LEADERSHIP, canCreateRole } from "../services/permissions.js";
import { INVITABLE_ROLES, expiryFrom, hashToken, inviteStatus, newInviteToken, passwordProblem } from "../services/invites.js";

const ROLES = INVITABLE_ROLES as [Role, ...Role[]];

const createSchema = z.object({
  firstName: z.string().trim().min(1, "Enter the first name").max(60),
  lastName: z.string().trim().min(1, "Enter the last name").max(60),
  email: z.string().trim().email("Enter a valid email").toLowerCase(),
  role: z.enum(ROLES as [string, ...string[]]),
});

const inviteSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  expiresAt: true,
  usedAt: true,
  revokedAt: true,
  createdAt: true,
} as const;

const present = (i: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date }) => ({ ...i, status: inviteStatus(i) });

/** Creates an invite and returns the link secret. It is shown once; only its hash is kept. */
export async function issueInvite(params: {
  schoolId: string;
  createdById: string;
  actorRole: Role;
  data: z.infer<typeof createSchema>;
}): Promise<
  { ok: false; code: number; message: string } | { ok: true; invite: ReturnType<typeof present>; token: string }
> {
  const { schoolId, createdById, actorRole, data } = params;
  const role = data.role as Role;
  if (!canCreateRole(actorRole, role)) {
    return { ok: false, code: 403, message: "Only a school administrator or principal can invite another administrator or principal" };
  }
  if (await prisma.user.findUnique({ where: { email: data.email } })) {
    return { ok: false, code: 409, message: "Someone already has an account with that email" };
  }
  const { token, hash } = newInviteToken();
  const invite = await prisma.$transaction(async (tx) => {
    // One live link per email: issuing a new one cancels the earlier link.
    await tx.staffInvite.updateMany({
      where: { schoolId, email: data.email, usedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return tx.staffInvite.create({
      data: { schoolId, email: data.email, firstName: data.firstName, lastName: data.lastName, role, tokenHash: hash, expiresAt: expiryFrom(), createdById },
      select: inviteSelect,
    });
  });
  await audit({ schoolId, userId: createdById, action: "invite.create", entity: "StaffInvite", entityId: invite.id, metadata: { role } });
  return { ok: true, invite: present(invite), token };
}

/** Used by a school's administrators. */
export const inviteAdminRouter = Router();
inviteAdminRouter.use(requireRole(...LEADERSHIP));

inviteAdminRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const rows = await prisma.staffInvite.findMany({
      where: { schoolId, revokedAt: null, OR: [{ usedAt: null }, { usedAt: { gte: since } }] },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: inviteSelect,
    });
    res.json({ invites: rows.map(present) });
  }),
);

inviteAdminRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = createSchema.parse(req.body);
    const r = await issueInvite({ schoolId, createdById: req.user!.id, actorRole: req.user!.role, data });
    if (!r.ok) return res.status(r.code).json({ error: r.message });
    res.status(201).json({ invite: r.invite, token: r.token });
  }),
);

/** Replaces a link that was lost or has expired. The old link stops working. */
inviteAdminRouter.post(
  "/:id/renew",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const old = await prisma.staffInvite.findFirst({ where: { id: req.params.id, schoolId } });
    if (!old) return res.status(404).json({ error: "Invitation not found" });
    if (old.usedAt) return res.status(409).json({ error: "This invitation has already been used" });
    const r = await issueInvite({
      schoolId,
      createdById: req.user!.id,
      actorRole: req.user!.role,
      data: { firstName: old.firstName, lastName: old.lastName, email: old.email, role: old.role },
    });
    if (!r.ok) return res.status(r.code).json({ error: r.message });
    res.status(201).json({ invite: r.invite, token: r.token });
  }),
);

inviteAdminRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const found = await prisma.staffInvite.findFirst({ where: { id: req.params.id, schoolId } });
    if (!found) return res.status(404).json({ error: "Invitation not found" });
    if (found.usedAt) return res.status(409).json({ error: "This invitation has already been used" });
    await prisma.staffInvite.update({ where: { id: found.id }, data: { revokedAt: new Date() } });
    await audit({ schoolId, userId: req.user!.id, action: "invite.revoke", entity: "StaffInvite", entityId: found.id });
    res.json({ ok: true });
  }),
);

/** Open to anyone holding a link. Every lookup is by the hash of a long random secret. */
export const publicInviteRouter = Router();
const limiter = new AttemptLimiter(20, 15 * 60 * 1000);

const GONE: Record<string, string> = {
  USED: "This link has already been used. Sign in with the password you chose.",
  REVOKED: "This link was cancelled. Ask your school administrator for a new one.",
  EXPIRED: "This link has expired. Ask your school administrator for a new one.",
};

async function findInvite(token: string, ip: string) {
  const wait = limiter.retryAfterSeconds(ip);
  if (wait > 0) return { ok: false, code: 429, error: "Too many attempts. Please wait a few minutes and try again." } as const;
  const invite = await prisma.staffInvite.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { school: { select: { name: true, status: true } } },
  });
  if (!invite) {
    limiter.fail(ip);
    return { ok: false, code: 404, error: "This link is not valid. Check that you copied all of it." } as const;
  }
  const status = inviteStatus(invite);
  if (status !== "PENDING") return { ok: false, code: 410, error: GONE[status] } as const;
  if (invite.school.status === "SUSPENDED") return { ok: false, code: 403, error: "This school's EduTrack account is suspended." } as const;
  return { ok: true, invite } as const;
}

publicInviteRouter.get(
  "/:token",
  asyncHandler(async (req, res) => {
    const r = await findInvite(req.params.token, req.ip ?? "");
    if (!r.ok) return res.status(r.code).json({ error: r.error });
    const i = r.invite;
    res.json({ invite: { school: i.school.name, firstName: i.firstName, lastName: i.lastName, email: i.email, role: i.role, expiresAt: i.expiresAt } });
  }),
);

publicInviteRouter.post(
  "/:token/accept",
  asyncHandler(async (req, res) => {
    const { password } = z.object({ password: z.string().min(1).max(200) }).parse(req.body);
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });
    const r = await findInvite(req.params.token, req.ip ?? "");
    if (!r.ok) return res.status(r.code).json({ error: r.error });
    const i = r.invite;
    if (await prisma.user.findUnique({ where: { email: i.email } })) {
      return res.status(409).json({ error: "An account with this email already exists. Sign in instead." });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    // Marking the invite used and creating the user happen together, and only if nobody used the link first.
    const user = await prisma.$transaction(async (tx) => {
      const claimed = await tx.staffInvite.updateMany({ where: { id: i.id, usedAt: null, revokedAt: null }, data: { usedAt: new Date() } });
      if (claimed.count !== 1) return null;
      return tx.user.create({
        data: { schoolId: i.schoolId, email: i.email, passwordHash, firstName: i.firstName, lastName: i.lastName, role: i.role, mustChangePassword: false, lastLoginAt: new Date() },
        select: { id: true, firstName: true, lastName: true, email: true, role: true, schoolId: true, mustChangePassword: true },
      });
    });
    if (!user) return res.status(410).json({ error: GONE.USED });
    await audit({ schoolId: i.schoolId, userId: user.id, action: "invite.accept", entity: "StaffInvite", entityId: i.id });
    const school = await prisma.school.findUnique({ where: { id: i.schoolId }, select: { name: true, curriculum: true, schoolType: true, disabledModules: true } });
    res.status(201).json({ token: signToken({ id: user.id, role: user.role, schoolId: user.schoolId }), user: { ...user, school } });
  }),
);

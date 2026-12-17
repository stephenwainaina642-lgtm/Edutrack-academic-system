import { prisma } from "./prisma.js";

export async function audit(params: {
  schoolId?: string | null;
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        schoolId: params.schoolId ?? null,
        userId: params.userId ?? null,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId ?? null,
        metadata: (params.metadata ?? undefined) as never,
      },
    });
  } catch (err) {
    // Auditing must never break the request that triggered it.
    console.error("audit log failed", err);
  }
}

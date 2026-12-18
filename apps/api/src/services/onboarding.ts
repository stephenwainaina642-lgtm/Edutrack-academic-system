import type { Prisma } from "@prisma/client";
import { defaultCalendar, defaultsFor, type Curriculum } from "./schoolDefaults.js";

export interface ProvisionInput {
  name: string;
  code: string;
  county?: string | null;
  curriculum: Curriculum;
  contactEmail?: string | null;
  contactPhone?: string | null;
  year: number;
  admin: { firstName: string; lastName: string; email: string; passwordHash: string };
}

/**
 * Creates a school with everything it needs to start: departments, subjects, class levels,
 * a grade scale, this year's calendar and its first administrator. Run inside a transaction
 * so a failure leaves nothing half-created.
 */
export async function provisionSchool(tx: Prisma.TransactionClient, input: ProvisionInput) {
  const defaults = defaultsFor(input.curriculum);
  const calendar = defaultCalendar(input.year);

  const school = await tx.school.create({
    data: {
      name: input.name,
      code: input.code,
      county: input.county || null,
      curriculum: input.curriculum,
      contactEmail: input.contactEmail || null,
      contactPhone: input.contactPhone || null,
    },
  });

  const departmentIds = new Map<string, string>();
  for (const name of defaults.departments) {
    const d = await tx.department.create({ data: { schoolId: school.id, name } });
    departmentIds.set(name, d.id);
  }

  await tx.subject.createMany({
    data: defaults.subjects.map((s) => ({
      schoolId: school.id,
      code: s.code,
      name: s.name,
      compulsory: s.compulsory,
      departmentId: departmentIds.get(s.department) ?? null,
    })),
  });

  await tx.classLevel.createMany({
    data: defaults.classLevels.map((c) => ({ schoolId: school.id, name: c.name, order: c.order })),
  });

  await tx.gradeScale.create({
    data: {
      schoolId: school.id,
      name: defaults.gradeScale.name,
      curriculum: input.curriculum,
      rankingPolicy: defaults.gradeScale.rankingPolicy,
      isDefault: true,
      boundaries: {
        create: defaults.gradeScale.boundaries.map((b) => ({
          grade: b.grade,
          minPercent: b.minPercent,
          points: b.points ?? null,
          descriptor: b.descriptor ?? null,
        })),
      },
    },
  });

  await tx.academicYear.create({
    data: {
      schoolId: school.id,
      name: calendar.year.name,
      startDate: calendar.year.startDate,
      endDate: calendar.year.endDate,
      current: true,
      terms: { create: calendar.terms },
    },
  });

  const admin = await tx.user.create({
    data: {
      schoolId: school.id,
      email: input.admin.email,
      firstName: input.admin.firstName,
      lastName: input.admin.lastName,
      role: "SCHOOL_ADMIN",
      passwordHash: input.admin.passwordHash,
      mustChangePassword: true,
    },
    select: { id: true, email: true, firstName: true, lastName: true },
  });

  return { school, admin };
}

import type { Prisma } from "@prisma/client";
import {
  curriculumOf,
  defaultCalendar,
  defaultsForType,
  subjectMatrix,
  type SchoolType,
} from "./schoolDefaults.js";

export interface ProvisionInput {
  name: string;
  code: string;
  county?: string | null;
  schoolType: SchoolType;
  contactEmail?: string | null;
  contactPhone?: string | null;
  year: number;
  /** Left out when the first administrator will join through an invite link instead. */
  admin?: { firstName: string; lastName: string; email: string; passwordHash: string };
}

export interface ApplyResult {
  departmentsAdded: number;
  subjectsAdded: number;
  levelsAdded: number;
  offeredAdded: number;
  scalesAdded: number;
}

/**
 * Brings a school up to the defaults for its type: departments, learning areas, class levels,
 * which learning areas each level offers, and grade scales. Safe to run again: it only adds what
 * is missing and never deletes or renames anything the school has changed.
 */
export async function applySchoolType(
  tx: Prisma.TransactionClient,
  schoolId: string,
  type: SchoolType,
): Promise<ApplyResult> {
  const d = defaultsForType(type);
  const result: ApplyResult = { departmentsAdded: 0, subjectsAdded: 0, levelsAdded: 0, offeredAdded: 0, scalesAdded: 0 };

  // Departments
  const depts = await tx.department.findMany({ where: { schoolId } });
  const deptId = new Map(depts.map((x) => [x.name, x.id]));
  for (const name of d.departments) {
    if (!deptId.has(name)) {
      const created = await tx.department.create({ data: { schoolId, name } });
      deptId.set(name, created.id);
      result.departmentsAdded++;
    }
  }

  // Learning areas
  const subjects = await tx.subject.findMany({ where: { schoolId } });
  const subjectByCode = new Map(subjects.map((x) => [x.code, x]));
  for (const sdef of d.subjects) {
    const have = subjectByCode.get(sdef.code);
    if (!have) {
      const created = await tx.subject.create({
        data: {
          schoolId,
          code: sdef.code,
          name: sdef.name,
          compulsory: sdef.compulsory,
          group: sdef.group,
          departmentId: deptId.get(sdef.department) ?? null,
        },
      });
      subjectByCode.set(sdef.code, created);
      result.subjectsAdded++;
    } else if (have.group === "OTHER" && sdef.group !== "OTHER") {
      // Older schools were created before subjects had a group. Fill it in, never overwrite.
      await tx.subject.update({ where: { id: have.id }, data: { group: sdef.group } });
    }
  }

  // Class levels
  const levels = await tx.classLevel.findMany({ where: { schoolId } });
  const levelByName = new Map(levels.map((x) => [x.name, x]));
  for (const ldef of d.classLevels) {
    const have = levelByName.get(ldef.name);
    if (!have) {
      const created = await tx.classLevel.create({
        data: { schoolId, name: ldef.name, order: ldef.order, phase: ldef.phase },
      });
      levelByName.set(ldef.name, created);
      result.levelsAdded++;
    } else {
      const data: { order?: number; phase?: typeof ldef.phase } = {};
      if (have.order !== ldef.order) data.order = ldef.order;
      // Levels made before phases existed carry the schema default; correct them, keep deliberate choices.
      if (have.phase === "SECONDARY_844" && ldef.phase !== "SECONDARY_844") data.phase = ldef.phase;
      if (Object.keys(data).length > 0) await tx.classLevel.update({ where: { id: have.id }, data });
    }
  }

  // Which learning areas each level offers
  const pairs = subjectMatrix(d)
    .map((p) => ({ classLevelId: levelByName.get(p.levelName)?.id, subjectId: subjectByCode.get(p.subjectCode)?.id }))
    .filter((p): p is { classLevelId: string; subjectId: string } => !!p.classLevelId && !!p.subjectId);
  const added = await tx.classLevelSubject.createMany({ data: pairs, skipDuplicates: true });
  result.offeredAdded = added.count;

  // Grade scales
  const scales = await tx.gradeScale.findMany({ where: { schoolId } });
  const scaleNames = new Set(scales.map((x) => x.name));
  let hasDefault = scales.some((x) => x.isDefault);
  for (const g of d.gradeScales) {
    if (scaleNames.has(g.name)) continue;
    const makeDefault = !hasDefault && g.isDefault;
    await tx.gradeScale.create({
      data: {
        schoolId,
        name: g.name,
        curriculum: curriculumOf(type),
        rankingPolicy: g.rankingPolicy,
        entryMode: g.entryMode,
        meanMethod: g.meanMethod,
        subjectRule: g.subjectRule,
        isDefault: makeDefault,
        boundaries: {
          create: g.boundaries.map((b) => ({
            grade: b.grade,
            minPercent: b.minPercent,
            points: b.points ?? null,
            descriptor: b.descriptor ?? null,
          })),
        },
      },
    });
    if (makeDefault) hasDefault = true;
    result.scalesAdded++;
  }
  return result;
}

/**
 * Creates a school with everything it needs to start: departments, learning areas, class levels,
 * grade scales, this year's calendar and its first administrator. Run inside a transaction
 * so a failure leaves nothing half-created.
 */
export async function provisionSchool(tx: Prisma.TransactionClient, input: ProvisionInput) {
  const calendar = defaultCalendar(input.year);

  const school = await tx.school.create({
    data: {
      name: input.name,
      code: input.code,
      county: input.county || null,
      curriculum: curriculumOf(input.schoolType),
      schoolType: input.schoolType,
      contactEmail: input.contactEmail || null,
      contactPhone: input.contactPhone || null,
    },
  });

  await applySchoolType(tx, school.id, input.schoolType);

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

  const admin = input.admin
    ? await tx.user.create({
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
      })
    : null;

  return { school, admin };
}

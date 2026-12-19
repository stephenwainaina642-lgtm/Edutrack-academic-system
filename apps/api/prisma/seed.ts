import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { CBE_DEFAULT_BOUNDARIES, KCSE_DEFAULT_BOUNDARIES } from "../src/services/grading.js";

const prisma = new PrismaClient();

async function main() {
  // The demo accounts share a public password, so this must never run against a live system.
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "yes") {
    throw new Error("Refusing to seed demo accounts in production.");
  }
  const password = await bcrypt.hash("ChangeMe123!", 10);

  const school = await prisma.school.upsert({
    where: { code: "DEMO001" },
    update: {},
    create: { name: "Demo Secondary School", code: "DEMO001", county: "Kiambu", curriculum: "KCSE_844" },
  });

  // Development convenience only. For a real deployment use `npm run create-superadmin` instead.
  await prisma.user.upsert({
    where: { email: "superadmin@edutrack.local" },
    update: {},
    create: { email: "superadmin@edutrack.local", passwordHash: password, firstName: "Super", lastName: "Admin", role: "SUPER_ADMIN" },
  });

  const staff = [
    { email: "principal@demo.local", firstName: "Grace", lastName: "Wanjiru", role: "PRINCIPAL" as const },
    { email: "examofficer@demo.local", firstName: "Peter", lastName: "Otieno", role: "EXAM_OFFICER" as const },
    { email: "teacher@demo.local", firstName: "Mary", lastName: "Achieng", role: "TEACHER" as const },
  ];
  const users: Record<string, string> = {};
  for (const s of staff) {
    const u = await prisma.user.upsert({
      where: { email: s.email },
      update: {},
      create: { ...s, passwordHash: password, schoolId: school.id },
    });
    users[s.role] = u.id;
  }

  const sciences = await prisma.department.upsert({
    where: { schoolId_name: { schoolId: school.id, name: "Sciences" } },
    update: {},
    create: { schoolId: school.id, name: "Sciences" },
  });
  const languages = await prisma.department.upsert({
    where: { schoolId_name: { schoolId: school.id, name: "Languages" } },
    update: {},
    create: { schoolId: school.id, name: "Languages" },
  });

  const subjectDefs = [
    { code: "101", name: "English", departmentId: languages.id, compulsory: true },
    { code: "102", name: "Kiswahili", departmentId: languages.id, compulsory: true },
    { code: "121", name: "Mathematics", departmentId: sciences.id, compulsory: true },
    { code: "231", name: "Biology", departmentId: sciences.id, compulsory: false },
    { code: "232", name: "Physics", departmentId: sciences.id, compulsory: false },
  ];
  const subjects = [];
  for (const s of subjectDefs) {
    subjects.push(
      await prisma.subject.upsert({
        where: { schoolId_code: { schoolId: school.id, code: s.code } },
        update: {},
        create: { ...s, schoolId: school.id },
      }),
    );
  }

  const year = await prisma.academicYear.upsert({
    where: { schoolId_name: { schoolId: school.id, name: "2026" } },
    update: {},
    create: { schoolId: school.id, name: "2026", startDate: new Date("2026-01-05"), endDate: new Date("2026-11-27"), current: true },
  });
  const term = await prisma.term.upsert({
    where: { academicYearId_name: { academicYearId: year.id, name: "Term 3" } },
    update: {},
    create: { academicYearId: year.id, name: "Term 3", startDate: new Date("2026-08-24"), endDate: new Date("2026-11-27") },
  });

  const form1 = await prisma.classLevel.upsert({
    where: { schoolId_name: { schoolId: school.id, name: "Form 1" } },
    update: {},
    create: { schoolId: school.id, name: "Form 1", order: 1 },
  });
  const east = await prisma.stream.upsert({
    where: { classLevelId_name: { classLevelId: form1.id, name: "East" } },
    update: {},
    create: { classLevelId: form1.id, name: "East" },
  });

  const names = [
    ["Amina", "Hassan"], ["Brian", "Kamau"], ["Cynthia", "Mutua"], ["Daniel", "Njoroge"],
    ["Esther", "Wambui"], ["Felix", "Omondi"], ["Gladys", "Chebet"], ["Hillary", "Kiprop"],
  ];
  const students = [];
  for (const [i, [firstName, lastName]] of names.entries()) {
    students.push(
      await prisma.student.upsert({
        where: { schoolId_admissionNumber: { schoolId: school.id, admissionNumber: `${1001 + i}` } },
        update: {},
        create: { schoolId: school.id, admissionNumber: `${1001 + i}`, firstName, lastName, streamId: east.id },
      }),
    );
  }

  for (const s of subjects) {
    await prisma.teacherAssignment.upsert({
      where: { teacherId_subjectId_streamId: { teacherId: users.TEACHER, subjectId: s.id, streamId: east.id } },
      update: {},
      create: { teacherId: users.TEACHER, subjectId: s.id, streamId: east.id },
    });
  }

  const kcse = await prisma.gradeScale.upsert({
    where: { schoolId_name: { schoolId: school.id, name: "KCSE 12-point" } },
    update: {},
    create: {
      schoolId: school.id,
      name: "KCSE 12-point",
      curriculum: "KCSE_844",
      isDefault: true,
      boundaries: { create: KCSE_DEFAULT_BOUNDARIES.map((b) => ({ grade: b.grade, minPercent: b.minPercent, points: b.points })) },
    },
  });
  await prisma.gradeScale.upsert({
    where: { schoolId_name: { schoolId: school.id, name: "CBE 4-level" } },
    update: {},
    create: {
      schoolId: school.id,
      name: "CBE 4-level",
      curriculum: "CBC_CBE",
      rankingPolicy: "NONE",
      boundaries: {
        create: CBE_DEFAULT_BOUNDARIES.map((b) => ({
          grade: b.grade,
          minPercent: b.minPercent,
          points: b.points,
          descriptor: b.descriptor,
        })),
      },
    },
  });

  const existing = await prisma.exam.findFirst({ where: { schoolId: school.id, name: "End of Term 3" } });
  if (!existing) {
    const exam = await prisma.exam.create({
      data: {
        schoolId: school.id,
        termId: term.id,
        gradeScaleId: kcse.id,
        name: "End of Term 3",
        status: "MARKING",
        subjects: { create: subjects.map((s) => ({ subjectId: s.id, maxMarks: 100 })) },
      },
      include: { subjects: true },
    });
    // Pre-create MISSING marks so submission progress is visible from day one.
    for (const es of exam.subjects) {
      await prisma.mark.createMany({
        data: students.map((st) => ({ examSubjectId: es.id, studentId: st.id, status: "MISSING" as const })),
      });
    }
  }

  console.log("Seeded. Demo logins (password ChangeMe123!): principal@demo.local, examofficer@demo.local, teacher@demo.local");
}

main().finally(() => prisma.$disconnect());

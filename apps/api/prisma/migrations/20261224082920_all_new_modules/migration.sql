/*
  Warnings:

  - A unique constraint covering the columns `[schoolId,upi]` on the table `Student` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'MPESA', 'BANK', 'CHEQUE', 'OTHER');

-- CreateEnum
CREATE TYPE "FeeApplies" AS ENUM ('ALL', 'BOARDERS', 'DAY_SCHOLARS');

-- CreateEnum
CREATE TYPE "ExeatStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'OUT', 'RETURNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SchoolType" AS ENUM ('PRIMARY', 'JUNIOR', 'BASIC_EDUCATION', 'SECONDARY_844');

-- CreateEnum
CREATE TYPE "LevelPhase" AS ENUM ('PRE_PRIMARY', 'LOWER_PRIMARY', 'UPPER_PRIMARY', 'JUNIOR_SCHOOL', 'SECONDARY_844');

-- CreateEnum
CREATE TYPE "EntryMode" AS ENUM ('MARKS', 'LEVELS');

-- CreateEnum
CREATE TYPE "MeanMethod" AS ENUM ('PERCENT', 'POINTS');

-- CreateEnum
CREATE TYPE "SubjectRule" AS ENUM ('ALL', 'BEST_SEVEN');

-- CreateEnum
CREATE TYPE "SubjectGroup" AS ENUM ('COMPULSORY', 'SCIENCE', 'HUMANITY', 'APPLIED', 'OTHER');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'DELIVERED', 'FAILED');

-- AlterEnum
ALTER TYPE "MessageStatus" ADD VALUE 'OPTED_OUT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "Role" ADD VALUE 'DEPUTY_PRINCIPAL';
ALTER TYPE "Role" ADD VALUE 'DIRECTOR_OF_STUDIES';
ALTER TYPE "Role" ADD VALUE 'REGISTRAR';
ALTER TYPE "Role" ADD VALUE 'BURSAR';

-- DropIndex
DROP INDEX "MessageLog_studentId_idx";

-- AlterTable
ALTER TABLE "ClassLevel" ADD COLUMN     "phase" "LevelPhase" NOT NULL DEFAULT 'SECONDARY_844';

-- AlterTable
ALTER TABLE "Exam" ADD COLUMN     "classLevelId" TEXT;

-- AlterTable
ALTER TABLE "GradeScale" ADD COLUMN     "entryMode" "EntryMode" NOT NULL DEFAULT 'MARKS',
ADD COLUMN     "meanMethod" "MeanMethod" NOT NULL DEFAULT 'PERCENT',
ADD COLUMN     "subjectRule" "SubjectRule" NOT NULL DEFAULT 'ALL';

-- AlterTable
ALTER TABLE "MessageLog" ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "deliveryError" TEXT,
ADD COLUMN     "deliveryStatus" "DeliveryStatus",
ADD COLUMN     "purpose" TEXT;

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "link" TEXT;

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "address" TEXT,
ADD COLUMN     "category" TEXT,
ADD COLUMN     "disabledModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "genderIntake" TEXT,
ADD COLUMN     "knecCode" TEXT,
ADD COLUMN     "motto" TEXT,
ADD COLUMN     "nemisCode" TEXT,
ADD COLUMN     "passMark" DOUBLE PRECISION NOT NULL DEFAULT 50,
ADD COLUMN     "principalName" TEXT,
ADD COLUMN     "residence" TEXT,
ADD COLUMN     "schoolType" "SchoolType" NOT NULL DEFAULT 'SECONDARY_844',
ADD COLUMN     "subCounty" TEXT,
ADD COLUMN     "supportThreshold" DOUBLE PRECISION NOT NULL DEFAULT 40;

-- AlterTable
ALTER TABLE "Stream" ADD COLUMN     "classTeacherId" TEXT;

-- AlterTable
ALTER TABLE "Student" ADD COLUMN     "dateOfBirth" TIMESTAMP(3),
ADD COLUMN     "exitReason" TEXT,
ADD COLUMN     "guardianName" TEXT,
ADD COLUMN     "residence" TEXT,
ADD COLUMN     "upi" TEXT;

-- AlterTable
ALTER TABLE "Subject" ADD COLUMN     "group" "SubjectGroup" NOT NULL DEFAULT 'OTHER';

-- CreateTable
CREATE TABLE "ClassLevelSubject" (
    "id" TEXT NOT NULL,
    "classLevelId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,

    CONSTRAINT "ClassLevelSubject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearnerTermRecord" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "daysOpen" INTEGER,
    "daysPresent" INTEGER,
    "classTeacherComment" TEXT,
    "headTeacherComment" TEXT,
    "competencies" JSONB,
    "values" JSONB,
    "cocurricular" TEXT,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearnerTermRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuardianOptOut" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuardianOptOut_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffInvite" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetablePeriod" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "isBreak" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "TimetablePeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableEntry" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "streamId" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "subjectId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "room" TEXT,

    CONSTRAINT "TimetableEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeeItem" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "classLevelId" TEXT,
    "name" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "appliesTo" "FeeApplies" NOT NULL DEFAULT 'ALL',

    CONSTRAINT "FeeItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeePayment" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "receiptNo" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT NOT NULL,
    "note" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,

    CONSTRAINT "FeePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeeAdjustment" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dormitory" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gender" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Dormitory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardingPlacement" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "dormitoryId" TEXT NOT NULL,
    "bed" TEXT,
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "BoardingPlacement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExeatRequest" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "leaveAt" TIMESTAMP(3) NOT NULL,
    "returnBy" TIMESTAMP(3) NOT NULL,
    "status" "ExeatStatus" NOT NULL DEFAULT 'PENDING',
    "approvedById" TEXT,
    "returnedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExeatRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClassLevelSubject_classLevelId_subjectId_key" ON "ClassLevelSubject"("classLevelId", "subjectId");

-- CreateIndex
CREATE INDEX "LearnerTermRecord_schoolId_termId_idx" ON "LearnerTermRecord"("schoolId", "termId");

-- CreateIndex
CREATE UNIQUE INDEX "LearnerTermRecord_studentId_termId_key" ON "LearnerTermRecord"("studentId", "termId");

-- CreateIndex
CREATE UNIQUE INDEX "GuardianOptOut_schoolId_phone_key" ON "GuardianOptOut"("schoolId", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "StaffInvite_tokenHash_key" ON "StaffInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "StaffInvite_schoolId_email_idx" ON "StaffInvite"("schoolId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "TimetablePeriod_schoolId_number_key" ON "TimetablePeriod"("schoolId", "number");

-- CreateIndex
CREATE INDEX "TimetableEntry_schoolId_idx" ON "TimetableEntry"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "TimetableEntry_streamId_periodId_dayOfWeek_key" ON "TimetableEntry"("streamId", "periodId", "dayOfWeek");

-- CreateIndex
CREATE UNIQUE INDEX "TimetableEntry_teacherId_periodId_dayOfWeek_key" ON "TimetableEntry"("teacherId", "periodId", "dayOfWeek");

-- CreateIndex
CREATE INDEX "FeeItem_schoolId_termId_idx" ON "FeeItem"("schoolId", "termId");

-- CreateIndex
CREATE INDEX "FeePayment_schoolId_termId_idx" ON "FeePayment"("schoolId", "termId");

-- CreateIndex
CREATE INDEX "FeePayment_studentId_idx" ON "FeePayment"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "FeePayment_schoolId_receiptNo_key" ON "FeePayment"("schoolId", "receiptNo");

-- CreateIndex
CREATE INDEX "FeeAdjustment_schoolId_termId_idx" ON "FeeAdjustment"("schoolId", "termId");

-- CreateIndex
CREATE UNIQUE INDEX "Dormitory_schoolId_name_key" ON "Dormitory"("schoolId", "name");

-- CreateIndex
CREATE INDEX "BoardingPlacement_schoolId_endedAt_idx" ON "BoardingPlacement"("schoolId", "endedAt");

-- CreateIndex
CREATE INDEX "BoardingPlacement_studentId_idx" ON "BoardingPlacement"("studentId");

-- CreateIndex
CREATE INDEX "ExeatRequest_schoolId_status_idx" ON "ExeatRequest"("schoolId", "status");

-- CreateIndex
CREATE INDEX "MessageLog_studentId_purpose_idx" ON "MessageLog"("studentId", "purpose");

-- CreateIndex
CREATE INDEX "MessageLog_providerRef_idx" ON "MessageLog"("providerRef");

-- CreateIndex
CREATE UNIQUE INDEX "Student_schoolId_upi_key" ON "Student"("schoolId", "upi");

-- AddForeignKey
ALTER TABLE "Stream" ADD CONSTRAINT "Stream_classTeacherId_fkey" FOREIGN KEY ("classTeacherId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassLevelSubject" ADD CONSTRAINT "ClassLevelSubject_classLevelId_fkey" FOREIGN KEY ("classLevelId") REFERENCES "ClassLevel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassLevelSubject" ADD CONSTRAINT "ClassLevelSubject_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearnerTermRecord" ADD CONSTRAINT "LearnerTermRecord_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearnerTermRecord" ADD CONSTRAINT "LearnerTermRecord_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearnerTermRecord" ADD CONSTRAINT "LearnerTermRecord_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exam" ADD CONSTRAINT "Exam_classLevelId_fkey" FOREIGN KEY ("classLevelId") REFERENCES "ClassLevel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuardianOptOut" ADD CONSTRAINT "GuardianOptOut_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffInvite" ADD CONSTRAINT "StaffInvite_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetablePeriod" ADD CONSTRAINT "TimetablePeriod_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEntry" ADD CONSTRAINT "TimetableEntry_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEntry" ADD CONSTRAINT "TimetableEntry_streamId_fkey" FOREIGN KEY ("streamId") REFERENCES "Stream"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEntry" ADD CONSTRAINT "TimetableEntry_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "TimetablePeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEntry" ADD CONSTRAINT "TimetableEntry_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEntry" ADD CONSTRAINT "TimetableEntry_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeItem" ADD CONSTRAINT "FeeItem_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeItem" ADD CONSTRAINT "FeeItem_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeItem" ADD CONSTRAINT "FeeItem_classLevelId_fkey" FOREIGN KEY ("classLevelId") REFERENCES "ClassLevel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeAdjustment" ADD CONSTRAINT "FeeAdjustment_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeAdjustment" ADD CONSTRAINT "FeeAdjustment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeAdjustment" ADD CONSTRAINT "FeeAdjustment_termId_fkey" FOREIGN KEY ("termId") REFERENCES "Term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeAdjustment" ADD CONSTRAINT "FeeAdjustment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dormitory" ADD CONSTRAINT "Dormitory_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardingPlacement" ADD CONSTRAINT "BoardingPlacement_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardingPlacement" ADD CONSTRAINT "BoardingPlacement_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardingPlacement" ADD CONSTRAINT "BoardingPlacement_dormitoryId_fkey" FOREIGN KEY ("dormitoryId") REFERENCES "Dormitory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExeatRequest" ADD CONSTRAINT "ExeatRequest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExeatRequest" ADD CONSTRAINT "ExeatRequest_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExeatRequest" ADD CONSTRAINT "ExeatRequest_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

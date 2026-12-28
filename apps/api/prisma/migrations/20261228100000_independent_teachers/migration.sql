-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('SCHOOL', 'INDEPENDENT_TEACHER');

-- CreateEnum
CREATE TYPE "BillingStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED');

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "accountType" "AccountType" NOT NULL DEFAULT 'SCHOOL';

-- CreateTable
CREATE TABLE "Subscription" (
    "schoolId" TEXT NOT NULL,
    "trialEndsAt" TIMESTAMP(3) NOT NULL,
    "paidUntil" TIMESTAMP(3),
    "phone" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("schoolId")
);

-- CreateTable
CREATE TABLE "BillingPayment" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "daysGranted" INTEGER NOT NULL,
    "status" "BillingStatus" NOT NULL DEFAULT 'PENDING',
    "merchantRequestId" TEXT,
    "checkoutRequestId" TEXT,
    "mpesaReceipt" TEXT,
    "resultCode" INTEGER,
    "resultDesc" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "BillingPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_phone_key" ON "Subscription"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "BillingPayment_checkoutRequestId_key" ON "BillingPayment"("checkoutRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingPayment_mpesaReceipt_key" ON "BillingPayment"("mpesaReceipt");

-- CreateIndex
CREATE INDEX "BillingPayment_schoolId_createdAt_idx" ON "BillingPayment"("schoolId", "createdAt");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingPayment" ADD CONSTRAINT "BillingPayment_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

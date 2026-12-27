-- CreateEnum
CREATE TYPE "JobSourceType" AS ENUM ('SCREENSHOT', 'TEXT', 'URL', 'MANUAL');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('SAVED', 'READY_TO_APPLY', 'APPLIED', 'INTERVIEW', 'OFFER', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ReferralSourceType" AS ENUM ('SCREENSHOT', 'TEXT', 'MANUAL');

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "location" TEXT,
    "employmentType" TEXT,
    "experienceLevel" TEXT,
    "salaryRange" TEXT,
    "jobUrl" TEXT,
    "sourceType" "JobSourceType" NOT NULL DEFAULT 'MANUAL',
    "status" "JobStatus" NOT NULL DEFAULT 'SAVED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferralContact" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "designation" TEXT,
    "email" TEXT,
    "linkedinUrl" TEXT,
    "notes" TEXT,
    "sourceType" "ReferralSourceType" NOT NULL DEFAULT 'MANUAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReferralContact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Job_userId_idx" ON "Job"("userId");

-- CreateIndex
CREATE INDEX "Job_userId_status_idx" ON "Job"("userId", "status");

-- CreateIndex
CREATE INDEX "Job_userId_createdAt_idx" ON "Job"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ReferralContact_userId_idx" ON "ReferralContact"("userId");

-- CreateIndex
CREATE INDEX "ReferralContact_userId_company_idx" ON "ReferralContact"("userId", "company");

-- CreateIndex
CREATE INDEX "ReferralContact_userId_email_idx" ON "ReferralContact"("userId", "email");

-- CreateIndex
CREATE INDEX "ReferralContact_userId_linkedinUrl_idx" ON "ReferralContact"("userId", "linkedinUrl");

-- CreateIndex
CREATE INDEX "ReferralContact_userId_createdAt_idx" ON "ReferralContact"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferralContact" ADD CONSTRAINT "ReferralContact_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

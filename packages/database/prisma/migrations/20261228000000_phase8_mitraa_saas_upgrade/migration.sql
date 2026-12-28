-- Non-destructive migration: Mitraa SaaS upgrade
-- Adds WITHDRAWN job status, User demo/plan flags, PublicProfile template/theme,
-- GmailMessageLog jobId/cc/bcc links, and DiscoveredContact table.

ALTER TYPE "JobStatus" ADD VALUE IF NOT EXISTS 'WITHDRAWN';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ContactVerificationStatus') THEN
    CREATE TYPE "ContactVerificationStatus" AS ENUM ('DISCOVERED', 'UNVERIFIED', 'VERIFIED');
  END IF;
END $$;

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "planTier" TEXT NOT NULL DEFAULT 'FREE';

ALTER TABLE "PublicProfile" ADD COLUMN IF NOT EXISTS "templateId" TEXT NOT NULL DEFAULT 'basic';
ALTER TABLE "PublicProfile" ADD COLUMN IF NOT EXISTS "theme" TEXT NOT NULL DEFAULT 'navy';

ALTER TABLE "GmailMessageLog" ADD COLUMN IF NOT EXISTS "jobId" TEXT;
ALTER TABLE "GmailMessageLog" ADD COLUMN IF NOT EXISTS "cc" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "GmailMessageLog" ADD COLUMN IF NOT EXISTS "bcc" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX IF NOT EXISTS "GmailMessageLog_userId_jobId_idx" ON "GmailMessageLog"("userId", "jobId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'GmailMessageLog_jobId_fkey') THEN
    ALTER TABLE "GmailMessageLog"
      ADD CONSTRAINT "GmailMessageLog_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "DiscoveredContact" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "jobId" TEXT,
  "company" TEXT NOT NULL,
  "domain" TEXT NOT NULL,
  "name" TEXT,
  "designation" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "sourceUrl" TEXT NOT NULL,
  "verificationStatus" "ContactVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
  "confidenceScore" INTEGER NOT NULL DEFAULT 50,
  "discoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "DiscoveredContact_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DiscoveredContact_userId_domain_email_key"
  ON "DiscoveredContact"("userId", "domain", "email");
CREATE INDEX IF NOT EXISTS "DiscoveredContact_userId_company_idx"
  ON "DiscoveredContact"("userId", "company");
CREATE INDEX IF NOT EXISTS "DiscoveredContact_userId_jobId_idx"
  ON "DiscoveredContact"("userId", "jobId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DiscoveredContact_userId_fkey') THEN
    ALTER TABLE "DiscoveredContact"
      ADD CONSTRAINT "DiscoveredContact_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DiscoveredContact_jobId_fkey') THEN
    ALTER TABLE "DiscoveredContact"
      ADD CONSTRAINT "DiscoveredContact_jobId_fkey"
      FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Non-destructive migration: add candidate preference fields to UserProfile and ProfessionalLink table

CREATE TYPE "ProfessionalLinkCategory" AS ENUM (
  'RESUME',
  'PORTFOLIO',
  'GITHUB',
  'LINKEDIN',
  'LEETCODE',
  'CODEFORCES',
  'GEEKSFORGEEKS',
  'WEBSITE',
  'INTRO_VIDEO',
  'WALKTHROUGH_VIDEO',
  'CUSTOM'
);

ALTER TABLE "UserProfile"
  ADD COLUMN IF NOT EXISTS "preferredRoles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "location" TEXT,
  ADD COLUMN IF NOT EXISTS "availability" TEXT;

CREATE TABLE IF NOT EXISTS "ProfessionalLink" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "description" TEXT,
  "category" "ProfessionalLinkCategory" NOT NULL DEFAULT 'CUSTOM',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ProfessionalLink_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ProfessionalLink_userId_sortOrder_idx"
  ON "ProfessionalLink"("userId", "sortOrder");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ProfessionalLink_userId_fkey'
  ) THEN
    ALTER TABLE "ProfessionalLink"
      ADD CONSTRAINT "ProfessionalLink_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

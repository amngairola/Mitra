-- Non-destructive migration: add portfolio builder customization, overrides,
-- opt-in phone, certifications/achievements, and Career Profile sync snapshot fields.

ALTER TABLE "PublicProfile"
  ADD COLUMN IF NOT EXISTS "accentColor" TEXT NOT NULL DEFAULT 'orange',
  ADD COLUMN IF NOT EXISTS "fontFamily" TEXT NOT NULL DEFAULT 'sans',
  ADD COLUMN IF NOT EXISTS "displayName" TEXT,
  ADD COLUMN IF NOT EXISTS "locationOverride" TEXT,
  ADD COLUMN IF NOT EXISTS "availabilityOverride" TEXT,
  ADD COLUMN IF NOT EXISTS "publicPhone" TEXT,
  ADD COLUMN IF NOT EXISTS "showPhone" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "certifications" JSONB,
  ADD COLUMN IF NOT EXISTS "achievements" JSONB,
  ADD COLUMN IF NOT EXISTS "careerSnapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "overriddenFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "lastSyncedAt" TIMESTAMP(3);

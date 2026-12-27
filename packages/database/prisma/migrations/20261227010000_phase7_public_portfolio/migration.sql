-- Non-destructive migration: add PublicProfile and PublicProfileSlugRedirect tables

CREATE TABLE IF NOT EXISTS "PublicProfile" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "isPublished" BOOLEAN NOT NULL DEFAULT false,
  "allowIndexing" BOOLEAN NOT NULL DEFAULT true,
  "headline" TEXT,
  "about" TEXT,
  "profileImage" TEXT,
  "contactEmail" TEXT,
  "showContactEmail" BOOLEAN NOT NULL DEFAULT false,
  "showAvailability" BOOLEAN NOT NULL DEFAULT false,
  "visibleSections" JSONB NOT NULL,
  "featuredProjectIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "hiddenProjectIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "visibleLinkIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PublicProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PublicProfile_userId_key" ON "PublicProfile"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "PublicProfile_slug_key" ON "PublicProfile"("slug");
CREATE INDEX IF NOT EXISTS "PublicProfile_slug_idx" ON "PublicProfile"("slug");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PublicProfile_userId_fkey'
  ) THEN
    ALTER TABLE "PublicProfile"
      ADD CONSTRAINT "PublicProfile_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "PublicProfileSlugRedirect" (
  "id" TEXT NOT NULL,
  "oldSlug" TEXT NOT NULL,
  "publicProfileId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PublicProfileSlugRedirect_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PublicProfileSlugRedirect_oldSlug_key"
  ON "PublicProfileSlugRedirect"("oldSlug");
CREATE INDEX IF NOT EXISTS "PublicProfileSlugRedirect_publicProfileId_idx"
  ON "PublicProfileSlugRedirect"("publicProfileId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PublicProfileSlugRedirect_publicProfileId_fkey'
  ) THEN
    ALTER TABLE "PublicProfileSlugRedirect"
      ADD CONSTRAINT "PublicProfileSlugRedirect_publicProfileId_fkey"
      FOREIGN KEY ("publicProfileId") REFERENCES "PublicProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "ComposioConnectionStatus" AS ENUM (
  'INITIATED',
  'INITIALIZING',
  'ACTIVE',
  'EXPIRED',
  'REVOKED',
  'INACTIVE',
  'FAILED',
  'DISCONNECTED'
);

-- CreateTable
CREATE TABLE "ComposioConnection" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "toolkit" TEXT NOT NULL,
  "authConfigId" TEXT NOT NULL,
  "sessionId" TEXT,
  "connectedAccountId" TEXT,
  "status" "ComposioConnectionStatus" NOT NULL DEFAULT 'INITIATED',
  "connectedEmail" TEXT,
  "lastError" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ComposioConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ComposioConnection_connectedAccountId_key" ON "ComposioConnection"("connectedAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "ComposioConnection_userId_toolkit_key" ON "ComposioConnection"("userId", "toolkit");

-- CreateIndex
CREATE INDEX "ComposioConnection_userId_idx" ON "ComposioConnection"("userId");

-- CreateIndex
CREATE INDEX "ComposioConnection_authConfigId_idx" ON "ComposioConnection"("authConfigId");

-- AddForeignKey
ALTER TABLE "ComposioConnection"
  ADD CONSTRAINT "ComposioConnection_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

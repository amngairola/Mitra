-- CreateEnum
CREATE TYPE "GmailMessageAction" AS ENUM ('DRAFT', 'SENT');

-- CreateTable
CREATE TABLE "GmailMessageLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" "GmailMessageAction" NOT NULL,
    "idempotencyKey" TEXT,
    "gmailDraftId" TEXT,
    "gmailMessageId" TEXT,
    "recipientEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GmailMessageLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GmailMessageLog_userId_idempotencyKey_key" ON "GmailMessageLog"("userId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "GmailMessageLog_userId_createdAt_idx" ON "GmailMessageLog"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "GmailMessageLog" ADD CONSTRAINT "GmailMessageLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

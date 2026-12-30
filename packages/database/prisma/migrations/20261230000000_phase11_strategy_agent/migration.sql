-- CreateTable
CREATE TABLE "ApplicationStrategyExecution" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "threadId" TEXT NOT NULL,
  "company" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'running',
  "currentStep" TEXT,
  "snapshot" JSONB NOT NULL,
  "errorMessage" TEXT,
  "totalDurationMs" INTEGER,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ApplicationStrategyExecution_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ApplicationStrategyExecution_threadId_key" ON "ApplicationStrategyExecution"("threadId");

-- CreateIndex
CREATE INDEX "ApplicationStrategyExecution_userId_createdAt_idx" ON "ApplicationStrategyExecution"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ApplicationStrategyExecution_userId_jobId_status_idx" ON "ApplicationStrategyExecution"("userId", "jobId", "status");

-- AddForeignKey
ALTER TABLE "ApplicationStrategyExecution"
  ADD CONSTRAINT "ApplicationStrategyExecution_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationStrategyExecution"
  ADD CONSTRAINT "ApplicationStrategyExecution_jobId_fkey"
  FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

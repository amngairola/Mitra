import type { ResumeStorage } from "./fileStorage.js";

export interface PendingResumeDeletion {
  userId: string;
  fileUrl: string;
  attempts: number;
  lastAttemptAt: string;
  lastError: string;
}

const MAX_QUEUE_SIZE = 200;
const pendingDeletions = new Map<string, PendingResumeDeletion>();

function queueKey(userId: string, fileUrl: string): string {
  return `${userId}::${fileUrl}`;
}

export function enqueuePendingResumeDeletion(
  userId: string,
  fileUrl: string,
  error: unknown,
): void {
  const key = queueKey(userId, fileUrl);
  const existing = pendingDeletions.get(key);
  const attempts = (existing?.attempts ?? 0) + 1;
  const lastError = error instanceof Error ? error.name : "StorageDeleteError";

  if (!existing && pendingDeletions.size >= MAX_QUEUE_SIZE) {
    const oldestKey = pendingDeletions.keys().next().value;
    if (oldestKey) pendingDeletions.delete(oldestKey);
  }

  pendingDeletions.set(key, {
    userId,
    fileUrl,
    attempts,
    lastAttemptAt: new Date().toISOString(),
    lastError,
  });

  console.warn(
    `[resume.cleanup] deletion_queued userScoped=true attempts=${attempts} reason=${lastError}`,
  );
}

export async function retryPendingResumeDeletions(
  storage: ResumeStorage,
  userId?: string,
): Promise<{ retried: number; succeeded: number; failed: number }> {
  let retried = 0;
  let succeeded = 0;
  let failed = 0;

  for (const [key, entry] of Array.from(pendingDeletions.entries())) {
    if (userId && entry.userId !== userId) continue;
    retried += 1;
    try {
      await storage.deleteFile(entry.fileUrl, entry.userId);
      pendingDeletions.delete(key);
      succeeded += 1;
    } catch (error) {
      failed += 1;
      enqueuePendingResumeDeletion(entry.userId, entry.fileUrl, error);
    }
  }

  return { retried, succeeded, failed };
}

export function getPendingResumeDeletions(userId?: string): PendingResumeDeletion[] {
  const entries = Array.from(pendingDeletions.values());
  return userId ? entries.filter((entry) => entry.userId === userId) : entries;
}

export function clearPendingResumeDeletionsForTests(): void {
  pendingDeletions.clear();
}

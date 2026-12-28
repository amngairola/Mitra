import { Prisma, PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

/**
 * Shared PrismaClient singleton.
 * Storing the instance on globalThis prevents opening too many
 * database connections during development hot-reloads.
 */
export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

const TRANSIENT_PRISMA_CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024"]);
const TRANSIENT_PG_CODES = new Set(["57P01", "E57P01", "57P02", "57P03", "ECONNRESET", "ETIMEDOUT", "EPIPE"]);

/**
 * Detects transient PostgreSQL / Neon disconnects (e.g. scale-to-zero or idle admin termination).
 */
export function isTransientDatabaseError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && TRANSIENT_PRISMA_CODES.has(error.code)) {
    return true;
  }
  if (typeof error === "object" && error !== null) {
    const record = error as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
    if (
      typeof record.code === "string" &&
      (TRANSIENT_PG_CODES.has(record.code) || TRANSIENT_PRISMA_CODES.has(record.code))
    ) {
      return true;
    }
    if (
      typeof record.meta?.code === "string" &&
      (TRANSIENT_PG_CODES.has(record.meta.code) || TRANSIENT_PRISMA_CODES.has(record.meta.code))
    ) {
      return true;
    }
    if (typeof record.message === "string") {
      if (
        /57P01|E57P01|terminating connection due to administrator command|server closed the connection unexpectedly|connection (?:reset|closed)|can't reach database server/i.test(
          record.message,
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Safe single-retry helper strictly for read-only / idempotent database operations.
 * On a transient Neon/PostgreSQL disconnect, waits briefly, reconnects once, and retries once.
 * Never use for non-idempotent side-effecting writes.
 */
export async function withTransientDbRetry<T>(
  operation: () => Promise<T>,
  options?: { delayMs?: number; reconnect?: () => Promise<void> },
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!isTransientDatabaseError(error)) {
      throw error;
    }
    const delayMs = options?.delayMs ?? 250;
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    try {
      if (options?.reconnect) {
        await options.reconnect();
      } else {
        await prisma.$connect();
      }
    } catch {
      // Proceed to one retry attempt; if still unreachable the caller handles the error safely.
    }
    return operation();
  }
}

export interface DatabaseConnectionStatus {
  status: "connected" | "disconnected";
  message?: string;
}

/**
 * Verifies that Prisma can reach PostgreSQL using a lightweight query.
 */
export async function checkDatabaseConnection(): Promise<DatabaseConnectionStatus> {
  try {
    await withTransientDbRetry(() => prisma.$queryRaw`SELECT 1`);
    return { status: "connected" };
  } catch (error) {
    const message =
      error instanceof Error ? error.message.split("\n").pop()?.trim() : "Unable to connect to database";

    return {
      status: "disconnected",
      message: message || "Unable to connect to database",
    };
  }
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
}

export { Prisma, PrismaClient } from "@prisma/client";

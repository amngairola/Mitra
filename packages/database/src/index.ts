import { PrismaClient } from "@prisma/client";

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

export interface DatabaseConnectionStatus {
  status: "connected" | "disconnected";
  message?: string;
}

/**
 * Verifies that Prisma can reach PostgreSQL using a lightweight query.
 */
export async function checkDatabaseConnection(): Promise<DatabaseConnectionStatus> {
  try {
    await prisma.$queryRaw`SELECT 1`;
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

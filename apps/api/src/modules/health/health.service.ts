import { checkDatabaseConnection } from "@applyflow/database";
import { healthResponseSchema, type HealthResponse } from "@applyflow/shared";
import { env } from "../../config/env.js";

/**
 * Lightweight health endpoint for Render cold-start wake-up checks.
 * Avoids hitting PostgreSQL on default pings so wake-up completes immediately
 * once Express is listening. Pass ?deep=1 to verify DB connectivity explicitly.
 */
export async function getHealthStatus(options?: { includeDb?: boolean }): Promise<HealthResponse> {
  const database = !options?.includeDb
    ? { status: "skipped" as const }
    : env.DATABASE_URL
      ? await checkDatabaseConnection()
      : {
          status: "disconnected" as const,
          message: "DATABASE_URL is not configured",
        };

  return healthResponseSchema.parse({
    status: "ok",
    service: "mitraa-api",
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    database,
  });
}

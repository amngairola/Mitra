import { checkDatabaseConnection } from "@applyflow/database";
import { healthResponseSchema, type HealthResponse } from "@applyflow/shared";
import { env } from "../../config/env.js";

export async function getHealthStatus(): Promise<HealthResponse> {
  const database = env.DATABASE_URL
    ? await checkDatabaseConnection()
    : {
        status: "disconnected" as const,
        message: "DATABASE_URL is not configured",
      };

  return healthResponseSchema.parse({
    status: "ok",
    service: "applyflow-api",
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    database,
  });
}

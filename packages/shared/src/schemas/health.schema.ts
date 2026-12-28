import { z } from "zod";

/**
 * Shared contract for GET /api/health.
 * Both the Express API and Next.js frontend reuse this schema
 * to guarantee request/response shape consistency.
 */
export const databaseHealthSchema = z.object({
  status: z.enum(["connected", "disconnected", "skipped"]),
  message: z.string().optional(),
});

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  environment: z.string(),
  timestamp: z.string().datetime(),
  uptimeSeconds: z.number().nonnegative(),
  database: databaseHealthSchema,
});

export type DatabaseHealth = z.infer<typeof databaseHealthSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;

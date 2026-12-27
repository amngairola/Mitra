import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
});

/**
 * Validated public frontend environment variables.
 * Next.js statically inlines only explicit process.env.NEXT_PUBLIC_* references.
 */
export const env = publicEnvSchema.parse({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000",
});

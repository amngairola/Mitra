import type { ApiErrorDetail } from "@applyflow/shared";
import { z } from "zod";

/**
 * Formats Zod validation issues into a consistent field/message list.
 */
export function formatZodIssues(error: z.ZodError): ApiErrorDetail[] {
  return error.issues.map((issue) => ({
    field: issue.path.join(".") || "root",
    message: issue.message,
  }));
}

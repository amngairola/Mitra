import type { ApiErrorDetail } from "@applyflow/shared";
import { z } from "zod";
import { AppError } from "./appError.js";

/**
 * Formats Zod validation issues into a consistent field/message list.
 */
export function formatZodIssues(error: z.ZodError): ApiErrorDetail[] {
  return error.issues.map((issue) => ({
    field: issue.path.join(".") || "root",
    message: issue.message,
  }));
}

/**
 * Validates arbitrary input against a Zod schema and returns the typed value.
 * Throws a 400 AppError if validation fails.
 */
export function parseWithSchema<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);

  if (!result.success) {
    const details = formatZodIssues(result.error)
      .map((detail) => `${detail.field}: ${detail.message}`)
      .join("; ");
    throw new AppError(400, "VALIDATION_ERROR", details || "Invalid request data");
  }

  return result.data;
}

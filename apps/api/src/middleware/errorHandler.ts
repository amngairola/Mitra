import { Prisma } from "@applyflow/database";
import type { ApiErrorResponse } from "@applyflow/shared";
import type { ErrorRequestHandler } from "express";
import multer from "multer";
import { ZodError } from "zod";
import { env } from "../config/env.js";
import { AppError } from "../utils/appError.js";
import { formatZodIssues } from "../utils/validation.js";

const PRISMA_UNAVAILABLE_CODES = new Set(["P1001", "P1002", "P1008", "P1017"]);
const NETWORK_UNAVAILABLE_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET"]);

function isServiceUnavailableError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError && PRISMA_UNAVAILABLE_CODES.has(err.code)) {
    return true;
  }
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && NETWORK_UNAVAILABLE_CODES.has(code)) {
      return true;
    }
  }
  return false;
}

/**
 * Centralized error-handling middleware.
 * Never leaks stack traces, Prisma/SQL details, password hashes, tokens, or sensitive payloads.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const response: ApiErrorResponse = {
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: formatZodIssues(err),
      },
    };
    res.status(400).json(response);
    return;
  }

  if (err instanceof multer.MulterError) {
    const isSizeError = err.code === "LIMIT_FILE_SIZE";
    const isScreenshot = err.field === "screenshot";
    const response: ApiErrorResponse = {
      error: {
        code: isSizeError ? "FILE_TOO_LARGE" : "UPLOAD_ERROR",
        message: isSizeError
          ? isScreenshot
            ? "Screenshot file exceeds the maximum allowed size of 5 MB"
            : `Resume file exceeds the maximum allowed size of ${env.MAX_RESUME_SIZE_MB} MB`
          : err.message,
      },
    };
    res.status(isSizeError ? 413 : 400).json(response);
    return;
  }

  if (err instanceof SyntaxError && "status" in err && err.status === 400 && "body" in err) {
    const response: ApiErrorResponse = {
      error: {
        code: "INVALID_JSON",
        message: "Request body contains invalid JSON",
      },
    };
    res.status(400).json(response);
    return;
  }

  if (err instanceof AppError) {
    const response: ApiErrorResponse = {
      error: {
        code: err.code,
        message: err.message,
      },
    };
    res.status(err.statusCode).json(response);
    return;
  }

  if (isServiceUnavailableError(err)) {
    console.error(
      "Service unavailable error:",
      err instanceof Error ? err.name : "DatabaseUnavailable",
    );
    const response: ApiErrorResponse = {
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "Service is temporarily unavailable. Please try again shortly.",
      },
    };
    res.status(503).json(response);
    return;
  }

  console.error("Unhandled server error:", err instanceof Error ? err.message : "Unknown error");

  const response: ApiErrorResponse = {
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred. Please try again.",
    },
  };
  res.status(500).json(response);
};

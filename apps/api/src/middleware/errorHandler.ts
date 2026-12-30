import { isTransientDatabaseError, Prisma } from "@applyflow/database";
import type { ApiErrorResponse } from "@applyflow/shared";
import type { ErrorRequestHandler } from "express";
import multer from "multer";
import { ZodError } from "zod";
import { env } from "../config/env.js";
import { AppError } from "../utils/appError.js";
import { formatZodIssues } from "../utils/validation.js";

const NETWORK_UNAVAILABLE_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET"]);

function isServiceUnavailableError(err: unknown): boolean {
  if (isTransientDatabaseError(err)) {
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
        ...(err.requestId ? { requestId: err.requestId } : {}),
      },
    };
    res.status(err.statusCode).json(response);
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2021" || err.code === "P2022") {
      console.error(`[prisma.schema_mismatch] code=${err.code} message=${err.message}`);
      const response: ApiErrorResponse = {
        error: {
          code: "DATABASE_SCHEMA_OUTDATED",
          message: "Service is temporarily unavailable while database updates are applied.",
        },
      };
      res.status(503).json(response);
      return;
    }

    if (err.code === "P2002") {
      const response: ApiErrorResponse = {
        error: {
          code: "CONFLICT",
          message: "A conflicting record already exists.",
        },
      };
      res.status(409).json(response);
      return;
    }

    if (err.code === "P2003" || err.code === "P2025") {
      const response: ApiErrorResponse = {
        error: {
          code: err.code === "P2025" ? "NOT_FOUND" : "INVALID_REFERENCE",
          message: "The referenced resource does not exist or is no longer available.",
        },
      };
      res.status(404).json(response);
      return;
    }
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

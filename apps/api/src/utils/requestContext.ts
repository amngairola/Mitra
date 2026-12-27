import type { RequestHandler } from "express";
import { AppError } from "./appError.js";

export function getAuthenticatedUserId(req: Parameters<RequestHandler>[0]): string {
  if (!req.authUser?.id) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return req.authUser.id;
}

export function getValidatedIdParam(
  res: Parameters<RequestHandler>[1],
  label = "Resource",
): string {
  const validated = res.locals.validated as { params?: { id?: string } } | undefined;
  const id = validated?.params?.id;
  if (!id) {
    throw new AppError(400, "INVALID_ID", `${label} ID is required`);
  }
  return id;
}

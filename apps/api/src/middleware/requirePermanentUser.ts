import { GUEST_UPGRADE_PROMPT_MESSAGE } from "@applyflow/shared";
import type { RequestHandler } from "express";
import { AppError } from "../utils/appError.js";

/**
 * Enforces that an endpoint is only accessible to permanent Google-authenticated accounts,
 * never temporary Guest/Demo sessions.
 */
export const requirePermanentUser: RequestHandler = (req, _res, next) => {
  if (!req.authUser?.id) {
    next(new AppError(401, "UNAUTHORIZED", "Authentication required"));
    return;
  }

  if (req.authUser.isGuest) {
    next(new AppError(403, "GUEST_UPGRADE_REQUIRED", GUEST_UPGRADE_PROMPT_MESSAGE));
    return;
  }

  next();
};

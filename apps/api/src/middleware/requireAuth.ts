import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { AppError } from "../utils/appError.js";
import {
  getDefaultTokenConfig,
  verifyAccessToken,
  type TokenConfig,
} from "../utils/authCrypto.js";

export function createRequireAuth(
  tokenConfig: TokenConfig = getDefaultTokenConfig(),
): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      next(new AppError(401, "UNAUTHORIZED", "Authentication required"));
      return;
    }

    const token = header.slice("Bearer ".length).trim();
    if (!token) {
      next(new AppError(401, "UNAUTHORIZED", "Access token is missing"));
      return;
    }

    try {
      const payload = verifyAccessToken(token, tokenConfig);
      if (
        payload.isGuest &&
        typeof payload.guestExpiresAt === "number" &&
        Date.now() >= payload.guestExpiresAt
      ) {
        next(
          new AppError(
            401,
            "GUEST_SESSION_EXPIRED",
            "Your guest session has expired. Continue with Google or start a new guest session.",
          ),
        );
        return;
      }
      req.authUser = {
        id: payload.sub,
        email: payload.email,
        isGuest: Boolean(payload.isGuest),
      };
      next();
    } catch (error) {
      if (error instanceof jwt.TokenExpiredError) {
        next(new AppError(401, "TOKEN_EXPIRED", "Access token has expired"));
        return;
      }
      next(new AppError(401, "INVALID_TOKEN", "Access token is invalid"));
    }
  };
}

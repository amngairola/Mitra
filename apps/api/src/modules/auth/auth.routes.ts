import { googleAuthRequestSchema, refreshTokenRequestSchema } from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { createRateLimit } from "../../middleware/rateLimit.js";
import { validateRequest } from "../../middleware/validate.js";
import { createAuthController } from "./auth.controller.js";
import type { AuthService, AuthSessionResult } from "./auth.service.js";

export function createAuthRouter(
  authService: AuthService,
  requireAuth: RequestHandler,
  createGuestSession?: () => Promise<AuthSessionResult>,
): Router {
  const router = Router();
  const controller = createAuthController(authService, createGuestSession);

  const googleLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: "auth:google",
  });
  const guestLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 20,
    keyPrefix: "auth:guest",
  });
  const refreshLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 60,
    keyPrefix: "auth:refresh",
  });

  router.post(
    "/google",
    googleLimit,
    validateRequest({ body: googleAuthRequestSchema }),
    controller.googleSignIn,
  );
  router.post("/guest", guestLimit, controller.guestSignIn);
  router.post(
    "/refresh",
    refreshLimit,
    validateRequest({ body: refreshTokenRequestSchema }),
    controller.refresh,
  );
  router.post("/logout", controller.logout);
  router.get("/me", requireAuth, controller.me);

  return router;
}

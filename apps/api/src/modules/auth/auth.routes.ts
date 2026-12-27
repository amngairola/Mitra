import {
  googleAuthRequestSchema,
  loginRequestSchema,
  refreshTokenRequestSchema,
  registerRequestSchema,
} from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { validateRequest } from "../../middleware/validate.js";
import { createAuthController } from "./auth.controller.js";
import type { AuthService } from "./auth.service.js";

export function createAuthRouter(authService: AuthService, requireAuth: RequestHandler): Router {
  const router = Router();
  const controller = createAuthController(authService);

  router.post("/register", validateRequest({ body: registerRequestSchema }), controller.register);
  router.post("/login", validateRequest({ body: loginRequestSchema }), controller.login);
  router.post("/google", validateRequest({ body: googleAuthRequestSchema }), controller.googleSignIn);
  router.post("/refresh", validateRequest({ body: refreshTokenRequestSchema }), controller.refresh);
  router.post("/logout", controller.logout);
  router.get("/me", requireAuth, controller.me);

  return router;
}

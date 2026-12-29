import { publicSlugParamSchema, upsertPublicProfileSchema } from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { createRateLimit } from "../../middleware/rateLimit.js";
import { requirePermanentUser } from "../../middleware/requirePermanentUser.js";
import { validateRequest } from "../../middleware/validate.js";
import type { TokenConfig } from "../../utils/authCrypto.js";
import { createPublicProfileController } from "./publicProfile.controller.js";
import type { PublicProfileService } from "./publicProfile.service.js";

export function createPublicProfileRouter(
  publicProfileService: PublicProfileService,
  requireAuth: RequestHandler,
  tokenConfig: TokenConfig,
): Router {
  const router = Router();
  const controller = createPublicProfileController(publicProfileService, tokenConfig);

  const checkSlugRateLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 60,
    keyPrefix: "public-profile:check-slug",
  });

  const publicReadRateLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 120,
    keyPrefix: "public-profile:read",
  });

  // Owner endpoints (strictly authenticated & scoped to req.authUser.id)
  router.get("/me", requireAuth, controller.getMe);
  router.put(
    "/me",
    requireAuth,
    requirePermanentUser,
    validateRequest({ body: upsertPublicProfileSchema }),
    controller.updateMe,
  );
  router.get("/preview", requireAuth, controller.getPreview);
  router.post("/sync", requireAuth, requirePermanentUser, controller.sync);
  router.post("/publish", requireAuth, requirePermanentUser, controller.publish);
  router.post("/unpublish", requireAuth, requirePermanentUser, controller.unpublish);

  // Public rate-limited endpoints (register before /:slug)
  router.get(
    "/check-slug/:slug",
    checkSlugRateLimit,
    validateRequest({ params: publicSlugParamSchema }),
    controller.checkSlug,
  );
  router.get(
    "/:slug",
    publicReadRateLimit,
    validateRequest({ params: publicSlugParamSchema }),
    controller.getPublic,
  );

  return router;
}

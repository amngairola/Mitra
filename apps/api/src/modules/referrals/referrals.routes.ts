import {
  createReferralSchema,
  extractReferralTextSchema,
  idParamSchema,
  listReferralsQuerySchema,
  referralSuggestionsQuerySchema,
  updateReferralSchema,
} from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { screenshotUpload } from "../../middleware/imageUpload.js";
import { requirePermanentUser } from "../../middleware/requirePermanentUser.js";
import { validateRequest } from "../../middleware/validate.js";
import { createReferralsController } from "./referrals.controller.js";
import type { ReferralsService } from "./referrals.service.js";

export function createReferralsRouter(
  referralsService: ReferralsService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const controller = createReferralsController(referralsService);

  router.use(requireAuth);

  // Extraction helpers (do NOT persist automatically — return editable draft data)
  router.post(
    "/extract/text",
    requirePermanentUser,
    validateRequest({ body: extractReferralTextSchema }),
    controller.extractText,
  );
  router.post(
    "/extract/screenshot",
    requirePermanentUser,
    screenshotUpload.single("screenshot"),
    controller.extractScreenshot,
  );

  // CRUD & Suggestions
  router.post(
    "/",
    requirePermanentUser,
    validateRequest({ body: createReferralSchema }),
    controller.create,
  );
  router.get("/", validateRequest({ query: listReferralsQuerySchema }), controller.list);
  router.get(
    "/suggestions",
    validateRequest({ query: referralSuggestionsQuerySchema }),
    controller.suggestions,
  );
  router.get("/:id", validateRequest({ params: idParamSchema }), controller.getById);
  router.put(
    "/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema, body: updateReferralSchema }),
    controller.update,
  );
  router.delete(
    "/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema }),
    controller.remove,
  );

  return router;
}

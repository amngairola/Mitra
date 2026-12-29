import { createGmailDraftSchema, sendGmailEmailSchema } from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { requirePermanentUser } from "../../middleware/requirePermanentUser.js";
import { validateRequest } from "../../middleware/validate.js";
import { createGmailController } from "./gmail.controller.js";
import type { GmailService } from "./gmail.service.js";

export function createGmailRouter(gmailService: GmailService, requireAuth: RequestHandler): Router {
  const router = Router();
  const controller = createGmailController(gmailService);

  router.get("/callback", controller.callback);

  router.get("/status", requireAuth, controller.status);
  router.get("/logs", requireAuth, controller.logs);
  router.get("/connect", requireAuth, requirePermanentUser, controller.connect);
  router.post(
    "/drafts",
    requireAuth,
    requirePermanentUser,
    validateRequest({ body: createGmailDraftSchema }),
    controller.createDraft,
  );
  router.post(
    "/send",
    requireAuth,
    requirePermanentUser,
    validateRequest({ body: sendGmailEmailSchema }),
    controller.send,
  );
  router.delete("/disconnect", requireAuth, requirePermanentUser, controller.disconnect);

  return router;
}

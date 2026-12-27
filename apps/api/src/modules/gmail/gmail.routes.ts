import { createGmailDraftSchema, sendGmailEmailSchema } from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { validateRequest } from "../../middleware/validate.js";
import { createGmailController } from "./gmail.controller.js";
import type { GmailService } from "./gmail.service.js";

export function createGmailRouter(gmailService: GmailService, requireAuth: RequestHandler): Router {
  const router = Router();
  const controller = createGmailController(gmailService);

  router.get("/callback", controller.callback);

  router.get("/status", requireAuth, controller.status);
  router.get("/logs", requireAuth, controller.logs);
  router.get("/connect", requireAuth, controller.connect);
  router.post(
    "/drafts",
    requireAuth,
    validateRequest({ body: createGmailDraftSchema }),
    controller.createDraft,
  );
  router.post(
    "/send",
    requireAuth,
    validateRequest({ body: sendGmailEmailSchema }),
    controller.send,
  );
  router.delete("/disconnect", requireAuth, controller.disconnect);

  return router;
}

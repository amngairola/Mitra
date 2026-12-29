import {
  composioConnectSchema,
  composioExecuteToolSchema,
  composioGmailConnectSchema,
  composioGmailDraftSchema,
  composioGmailSendDraftSchema,
  composioGmailSendSchema,
  composioGmailVerifySchema,
  composioSearchToolsSchema,
} from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { requirePermanentUser } from "../../middleware/requirePermanentUser.js";
import { validateRequest } from "../../middleware/validate.js";
import { createComposioController } from "./composio.controller.js";
import type { ComposioService } from "./composio.service.js";

export function createComposioRouter(
  composioService: ComposioService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const controller = createComposioController(composioService);

  // Public signed-state OAuth redirect callback
  router.get("/gmail/callback", controller.gmailCallback);

  router.use(requireAuth);

  router.get("/status", controller.status);
  router.post(
    "/connect",
    requirePermanentUser,
    validateRequest({ body: composioConnectSchema }),
    controller.connect,
  );
  router.post(
    "/tools/search",
    requirePermanentUser,
    validateRequest({ body: composioSearchToolsSchema }),
    controller.searchTools,
  );
  router.post(
    "/tools/execute",
    requirePermanentUser,
    validateRequest({ body: composioExecuteToolSchema }),
    controller.executeTool,
  );

  // Dedicated custom OAuth Gmail connection management & draft/send endpoints
  router.get("/gmail/status", controller.gmailStatus);
  router.post(
    "/gmail/connect",
    requirePermanentUser,
    validateRequest({ body: composioGmailConnectSchema }),
    controller.gmailConnect,
  );
  router.post(
    "/gmail/verify",
    requirePermanentUser,
    validateRequest({ body: composioGmailVerifySchema }),
    controller.gmailVerify,
  );
  router.delete("/gmail/disconnect", requirePermanentUser, controller.gmailDisconnect);
  router.post(
    "/gmail/drafts",
    requirePermanentUser,
    validateRequest({ body: composioGmailDraftSchema }),
    controller.gmailCreateDraft,
  );
  router.get("/gmail/drafts/:draftId", requirePermanentUser, controller.gmailGetDraft);
  router.post(
    "/gmail/drafts/:draftId/send",
    requirePermanentUser,
    validateRequest({ body: composioGmailSendDraftSchema }),
    controller.gmailSendDraft,
  );
  router.post(
    "/gmail/send",
    requirePermanentUser,
    validateRequest({ body: composioGmailSendSchema }),
    controller.gmailSendEmail,
  );

  return router;
}

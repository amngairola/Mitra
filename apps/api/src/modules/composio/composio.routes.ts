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
    validateRequest({ body: composioConnectSchema }),
    controller.connect,
  );
  router.post(
    "/tools/search",
    validateRequest({ body: composioSearchToolsSchema }),
    controller.searchTools,
  );
  router.post(
    "/tools/execute",
    validateRequest({ body: composioExecuteToolSchema }),
    controller.executeTool,
  );

  // Dedicated custom OAuth Gmail connection management & draft/send endpoints
  router.get("/gmail/status", controller.gmailStatus);
  router.post(
    "/gmail/connect",
    validateRequest({ body: composioGmailConnectSchema }),
    controller.gmailConnect,
  );
  router.post(
    "/gmail/verify",
    validateRequest({ body: composioGmailVerifySchema }),
    controller.gmailVerify,
  );
  router.delete("/gmail/disconnect", controller.gmailDisconnect);
  router.post(
    "/gmail/drafts",
    validateRequest({ body: composioGmailDraftSchema }),
    controller.gmailCreateDraft,
  );
  router.get("/gmail/drafts/:draftId", controller.gmailGetDraft);
  router.post(
    "/gmail/drafts/:draftId/send",
    validateRequest({ body: composioGmailSendDraftSchema }),
    controller.gmailSendDraft,
  );
  router.post(
    "/gmail/send",
    validateRequest({ body: composioGmailSendSchema }),
    controller.gmailSendEmail,
  );

  return router;
}

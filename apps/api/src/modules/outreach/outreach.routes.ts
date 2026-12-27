import { generateOutreachRequestSchema } from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { validateRequest } from "../../middleware/validate.js";
import { createOutreachController } from "./outreach.controller.js";
import type { OutreachService } from "./outreach.service.js";

export function createOutreachRouter(
  outreachService: OutreachService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const controller = createOutreachController(outreachService);

  router.use(requireAuth);
  router.post(
    "/generate",
    validateRequest({ body: generateOutreachRequestSchema }),
    controller.generate,
  );

  return router;
}

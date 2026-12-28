import { generateOutreachRequestSchema } from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { createRateLimit } from "../../middleware/rateLimit.js";
import { validateRequest } from "../../middleware/validate.js";
import { createOutreachController } from "./outreach.controller.js";
import type { OutreachService } from "./outreach.service.js";

export function createOutreachRouter(
  outreachService: OutreachService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const controller = createOutreachController(outreachService);
  const outreachRateLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 20,
    keyPrefix: "outreach:generate",
  });

  router.use(requireAuth);
  router.get("/providers", controller.providers);
  router.post(
    "/generate",
    outreachRateLimit,
    validateRequest({ body: generateOutreachRequestSchema }),
    controller.generate,
  );

  return router;
}

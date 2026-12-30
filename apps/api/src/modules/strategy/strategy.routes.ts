import {
  approveStrategyRequestSchema,
  regenerateStrategyEmailRequestSchema,
  startStrategyRequestSchema,
} from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { createRateLimit } from "../../middleware/rateLimit.js";
import { requirePermanentUser } from "../../middleware/requirePermanentUser.js";
import { validateRequest } from "../../middleware/validate.js";
import { createStrategyController } from "./strategy.controller.js";
import type { StrategyService } from "./strategy.service.js";

export function createStrategyRouter(
  strategyService: StrategyService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const controller = createStrategyController(strategyService);

  const strategyRateLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 20,
    keyPrefix: "strategy:execute",
  });

  router.use(requireAuth);

  router.get("/executions", controller.listExecutions);
  router.get("/executions/:executionId", controller.getExecution);
  router.get("/executions/:executionId/stream", controller.streamExecution);

  router.post(
    "/executions",
    requirePermanentUser,
    strategyRateLimit,
    validateRequest({ body: startStrategyRequestSchema }),
    controller.startExecution,
  );

  router.post(
    "/executions/:executionId/approve",
    requirePermanentUser,
    validateRequest({ body: approveStrategyRequestSchema }),
    controller.approveExecution,
  );

  router.post(
    "/executions/:executionId/regenerate-email",
    requirePermanentUser,
    strategyRateLimit,
    validateRequest({ body: regenerateStrategyEmailRequestSchema }),
    controller.regenerateEmail,
  );

  return router;
}

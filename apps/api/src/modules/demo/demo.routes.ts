import { Router, type RequestHandler } from "express";
import { createRateLimit } from "../../middleware/rateLimit.js";
import { createDemoController } from "./demo.controller.js";
import type { DemoService } from "./demo.service.js";

export function createDemoRouter(demoService: DemoService, requireAuth: RequestHandler): Router {
  const router = Router();
  const controller = createDemoController(demoService);

  const guestLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 60,
    keyPrefix: "demo:guest",
  });
  const demoLoginLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 20,
    keyPrefix: "demo:login",
  });
  const demoResetLimit = createRateLimit({
    windowMs: 60_000,
    maxRequests: 5,
    keyPrefix: "demo:reset",
  });

  router.get("/guest", guestLimit, controller.guest);
  router.post("/login", demoLoginLimit, controller.login);
  router.post("/reset", requireAuth, demoResetLimit, controller.reset);

  return router;
}

import type { RequestHandler } from "express";
import { setRefreshCookie } from "../auth/auth.controller.js";
import { getAuthenticatedUserId } from "../../utils/requestContext.js";
import type { DemoService } from "./demo.service.js";

export function createDemoController(demoService: DemoService) {
  const guest: RequestHandler = (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=60");
    res.status(200).json(demoService.getGuestData());
  };

  const login: RequestHandler = async (_req, res) => {
    const result = await demoService.loginAsDemo();
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    res.status(200).json(result.response);
  };

  const reset: RequestHandler = async (req, res) => {
    await demoService.resetDemoData(getAuthenticatedUserId(req));
    res.status(200).json({ message: "Demo workspace reset to sample data." });
  };

  return { guest, login, reset };
}

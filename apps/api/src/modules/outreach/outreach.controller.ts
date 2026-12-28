import type { RequestHandler } from "express";
import { getAuthenticatedUserId } from "../../utils/requestContext.js";
import type { OutreachService } from "./outreach.service.js";

export function createOutreachController(outreachService: OutreachService) {
  const generate: RequestHandler = async (req, res) => {
    const result = await outreachService.generateOutreach(getAuthenticatedUserId(req), req.body);
    res.status(200).json(result);
  };

  const providers: RequestHandler = (_req, res) => {
    res.status(200).json(outreachService.getProviderHealth());
  };

  return { generate, providers };
}

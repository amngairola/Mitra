import type { RequestHandler } from "express";
import { getHealthStatus } from "./health.service.js";

export const getHealthController: RequestHandler = async (_req, res) => {
  const health = await getHealthStatus();
  res.status(200).json(health);
};

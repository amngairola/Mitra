import type { RequestHandler } from "express";
import { getHealthStatus } from "./health.service.js";

export const getHealthController: RequestHandler = async (req, res) => {
  const includeDb = req.query.deep === "1" || req.query.deep === "true";
  const health = await getHealthStatus({ includeDb });
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json(health);
};

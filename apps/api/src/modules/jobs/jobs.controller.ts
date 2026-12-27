import type { ListJobsQuery } from "@applyflow/shared";
import type { RequestHandler } from "express";
import { AppError } from "../../utils/appError.js";
import { getAuthenticatedUserId, getValidatedIdParam } from "../../utils/requestContext.js";
import type { JobsService } from "./jobs.service.js";

export function createJobsController(jobsService: JobsService) {
  const create: RequestHandler = async (req, res) => {
    const job = await jobsService.create(getAuthenticatedUserId(req), req.body);
    res.status(201).json({ job });
  };

  const list: RequestHandler = async (req, res) => {
    const validated = res.locals.validated as { query: ListJobsQuery };
    const result = await jobsService.list(getAuthenticatedUserId(req), validated.query);
    res.status(200).json(result);
  };

  const getById: RequestHandler = async (req, res) => {
    const job = await jobsService.getById(getAuthenticatedUserId(req), getValidatedIdParam(res, "Job"));
    res.status(200).json({ job });
  };

  const update: RequestHandler = async (req, res) => {
    const job = await jobsService.update(
      getAuthenticatedUserId(req),
      getValidatedIdParam(res, "Job"),
      req.body,
    );
    res.status(200).json({ job });
  };

  const updateStatus: RequestHandler = async (req, res) => {
    const job = await jobsService.updateStatus(
      getAuthenticatedUserId(req),
      getValidatedIdParam(res, "Job"),
      req.body.status,
    );
    res.status(200).json({ job });
  };

  const remove: RequestHandler = async (req, res) => {
    await jobsService.remove(getAuthenticatedUserId(req), getValidatedIdParam(res, "Job"));
    res.status(204).send();
  };

  const extractText: RequestHandler = async (req, res) => {
    const extracted = jobsService.extractFromText(req.body.text);
    res.status(200).json({ extracted });
  };

  const extractScreenshot: RequestHandler = async (req, res) => {
    if (!req.file) {
      throw new AppError(
        400,
        "MISSING_FILE",
        "Please attach a screenshot image using the 'screenshot' field",
      );
    }
    const extracted = await jobsService.extractFromScreenshot(req.file.buffer);
    res.status(200).json({ extracted });
  };

  const extractUrl: RequestHandler = async (req, res) => {
    const extracted = await jobsService.extractFromUrl(req.body.url);
    res.status(200).json({ extracted });
  };

  return {
    create,
    list,
    getById,
    update,
    updateStatus,
    remove,
    extractText,
    extractScreenshot,
    extractUrl,
  };
}

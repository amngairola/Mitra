import {
  createJobSchema,
  extractJobTextSchema,
  extractJobUrlSchema,
  idParamSchema,
  listJobsQuerySchema,
  updateJobSchema,
  updateJobStatusSchema,
} from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import { screenshotUpload } from "../../middleware/imageUpload.js";
import { requirePermanentUser } from "../../middleware/requirePermanentUser.js";
import { validateRequest } from "../../middleware/validate.js";
import { createJobsController } from "./jobs.controller.js";
import type { JobsService } from "./jobs.service.js";

export function createJobsRouter(jobsService: JobsService, requireAuth: RequestHandler): Router {
  const router = Router();
  const controller = createJobsController(jobsService);

  router.use(requireAuth);

  // Extraction helpers (do NOT persist automatically — return editable draft data)
  router.post(
    "/extract/text",
    requirePermanentUser,
    validateRequest({ body: extractJobTextSchema }),
    controller.extractText,
  );
  router.post(
    "/extract/screenshot",
    requirePermanentUser,
    screenshotUpload.single("screenshot"),
    controller.extractScreenshot,
  );
  router.post(
    "/extract/url",
    requirePermanentUser,
    validateRequest({ body: extractJobUrlSchema }),
    controller.extractUrl,
  );

  // CRUD
  router.post(
    "/",
    requirePermanentUser,
    validateRequest({ body: createJobSchema }),
    controller.create,
  );
  router.get("/", validateRequest({ query: listJobsQuerySchema }), controller.list);
  router.get("/:id", validateRequest({ params: idParamSchema }), controller.getById);
  router.put(
    "/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema, body: updateJobSchema }),
    controller.update,
  );
  router.patch(
    "/:id/status",
    requirePermanentUser,
    validateRequest({ params: idParamSchema, body: updateJobStatusSchema }),
    controller.updateStatus,
  );
  router.delete(
    "/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema }),
    controller.remove,
  );

  return router;
}

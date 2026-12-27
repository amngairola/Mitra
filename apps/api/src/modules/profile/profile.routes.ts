import {
  createEducationSchema,
  createExperienceSchema,
  createProfessionalLinkSchema,
  createProfileMediaSchema,
  createProjectSchema,
  createSkillSchema,
  idParamSchema,
  reorderProfessionalLinksSchema,
  updateEducationSchema,
  updateExperienceSchema,
  updateProfessionalLinkSchema,
  updateProfileSchema,
  updateProjectSchema,
  updateSkillSchema,
} from "@applyflow/shared";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { env } from "../../config/env.js";
import { validateRequest } from "../../middleware/validate.js";
import { AppError } from "../../utils/appError.js";
import { createProfileController } from "./profile.controller.js";
import type { ProfileService } from "./profile.service.js";

const resumeUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.maxResumeSizeBytes,
    files: 1,
  },
  fileFilter(_req, file, callback) {
    const isPdfMime = file.mimetype === "application/pdf";
    const isPdfExt = file.originalname.toLowerCase().endsWith(".pdf");
    if (!isPdfMime || !isPdfExt) {
      callback(new AppError(400, "INVALID_FILE_TYPE", "Only PDF resume files are allowed"));
      return;
    }
    callback(null, true);
  },
});

export function createProfileRouter(
  profileService: ProfileService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const controller = createProfileController(profileService);

  router.use(requireAuth);

  // Core profile
  router.get("/", controller.getProfile);
  router.put("/", validateRequest({ body: updateProfileSchema }), controller.updateProfile);

  // Resume & safe classification repair
  router.post("/resume", resumeUpload.single("resume"), controller.uploadResume);
  router.get("/resume", controller.getResume);
  router.post("/repair-classification", controller.repairClassification);

  // Media
  router.get("/media", controller.listMedia);
  router.post("/media", validateRequest({ body: createProfileMediaSchema }), controller.createMedia);
  router.delete(
    "/media/:id",
    validateRequest({ params: idParamSchema }),
    controller.deleteMedia,
  );

  // Professional Links CRUD & Reorder
  router.get("/links", controller.listLinks);
  router.post(
    "/links",
    validateRequest({ body: createProfessionalLinkSchema }),
    controller.createLink,
  );
  router.patch(
    "/links/reorder",
    validateRequest({ body: reorderProfessionalLinksSchema }),
    controller.reorderLinks,
  );
  router.put(
    "/links/:id",
    validateRequest({ params: idParamSchema, body: updateProfessionalLinkSchema }),
    controller.updateLink,
  );
  router.delete(
    "/links/:id",
    validateRequest({ params: idParamSchema }),
    controller.deleteLink,
  );

  // Skills CRUD
  router.get("/skills", controller.listSkills);
  router.post("/skills", validateRequest({ body: createSkillSchema }), controller.createSkill);
  router.put(
    "/skills/:id",
    validateRequest({ params: idParamSchema, body: updateSkillSchema }),
    controller.updateSkill,
  );
  router.delete("/skills/:id", validateRequest({ params: idParamSchema }), controller.deleteSkill);

  // Education CRUD
  router.get("/education", controller.listEducation);
  router.post(
    "/education",
    validateRequest({ body: createEducationSchema }),
    controller.createEducation,
  );
  router.put(
    "/education/:id",
    validateRequest({ params: idParamSchema, body: updateEducationSchema }),
    controller.updateEducation,
  );
  router.delete(
    "/education/:id",
    validateRequest({ params: idParamSchema }),
    controller.deleteEducation,
  );

  // Projects CRUD
  router.get("/projects", controller.listProjects);
  router.post(
    "/projects",
    validateRequest({ body: createProjectSchema }),
    controller.createProject,
  );
  router.put(
    "/projects/:id",
    validateRequest({ params: idParamSchema, body: updateProjectSchema }),
    controller.updateProject,
  );
  router.delete(
    "/projects/:id",
    validateRequest({ params: idParamSchema }),
    controller.deleteProject,
  );

  // Experience CRUD
  router.get("/experience", controller.listExperience);
  router.post(
    "/experience",
    validateRequest({ body: createExperienceSchema }),
    controller.createExperience,
  );
  router.put(
    "/experience/:id",
    validateRequest({ params: idParamSchema, body: updateExperienceSchema }),
    controller.updateExperience,
  );
  router.delete(
    "/experience/:id",
    validateRequest({ params: idParamSchema }),
    controller.deleteExperience,
  );

  return router;
}

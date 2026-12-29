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
import { requirePermanentUser } from "../../middleware/requirePermanentUser.js";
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
  router.put(
    "/",
    requirePermanentUser,
    validateRequest({ body: updateProfileSchema }),
    controller.updateProfile,
  );

  // Resume & safe classification repair
  router.post(
    "/resume",
    requirePermanentUser,
    resumeUpload.single("resume"),
    controller.uploadResume,
  );
  router.get("/resume", controller.getResume);
  router.post("/repair-classification", requirePermanentUser, controller.repairClassification);

  // Media
  router.get("/media", controller.listMedia);
  router.post(
    "/media",
    requirePermanentUser,
    validateRequest({ body: createProfileMediaSchema }),
    controller.createMedia,
  );
  router.delete(
    "/media/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema }),
    controller.deleteMedia,
  );

  // Professional Links CRUD & Reorder
  router.get("/links", controller.listLinks);
  router.post(
    "/links",
    requirePermanentUser,
    validateRequest({ body: createProfessionalLinkSchema }),
    controller.createLink,
  );
  router.patch(
    "/links/reorder",
    requirePermanentUser,
    validateRequest({ body: reorderProfessionalLinksSchema }),
    controller.reorderLinks,
  );
  router.put(
    "/links/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema, body: updateProfessionalLinkSchema }),
    controller.updateLink,
  );
  router.delete(
    "/links/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema }),
    controller.deleteLink,
  );

  // Skills CRUD
  router.get("/skills", controller.listSkills);
  router.post(
    "/skills",
    requirePermanentUser,
    validateRequest({ body: createSkillSchema }),
    controller.createSkill,
  );
  router.put(
    "/skills/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema, body: updateSkillSchema }),
    controller.updateSkill,
  );
  router.delete(
    "/skills/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema }),
    controller.deleteSkill,
  );

  // Education CRUD
  router.get("/education", controller.listEducation);
  router.post(
    "/education",
    requirePermanentUser,
    validateRequest({ body: createEducationSchema }),
    controller.createEducation,
  );
  router.put(
    "/education/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema, body: updateEducationSchema }),
    controller.updateEducation,
  );
  router.delete(
    "/education/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema }),
    controller.deleteEducation,
  );

  // Projects CRUD
  router.get("/projects", controller.listProjects);
  router.post(
    "/projects",
    requirePermanentUser,
    validateRequest({ body: createProjectSchema }),
    controller.createProject,
  );
  router.put(
    "/projects/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema, body: updateProjectSchema }),
    controller.updateProject,
  );
  router.delete(
    "/projects/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema }),
    controller.deleteProject,
  );

  // Experience CRUD
  router.get("/experience", controller.listExperience);
  router.post(
    "/experience",
    requirePermanentUser,
    validateRequest({ body: createExperienceSchema }),
    controller.createExperience,
  );
  router.put(
    "/experience/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema, body: updateExperienceSchema }),
    controller.updateExperience,
  );
  router.delete(
    "/experience/:id",
    requirePermanentUser,
    validateRequest({ params: idParamSchema }),
    controller.deleteExperience,
  );

  return router;
}

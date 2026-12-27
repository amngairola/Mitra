import type { RequestHandler } from "express";
import { AppError } from "../../utils/appError.js";
import { getAuthenticatedUserId, getValidatedIdParam } from "../../utils/requestContext.js";
import type { ProfileService } from "./profile.service.js";

export function createProfileController(profileService: ProfileService) {
  const getProfile: RequestHandler = async (req, res) => {
    const data = await profileService.getProfile(getAuthenticatedUserId(req));
    res.status(200).json(data);
  };

  const updateProfile: RequestHandler = async (req, res) => {
    const data = await profileService.updateProfile(getAuthenticatedUserId(req), req.body);
    res.status(200).json(data);
  };

  // Resume
  const uploadResume: RequestHandler = async (req, res) => {
    if (!req.file) {
      throw new AppError(400, "MISSING_FILE", "Please attach a PDF file using the 'resume' field");
    }
    const result = await profileService.uploadResume(getAuthenticatedUserId(req), req.file.buffer);
    res.status(201).json(result);
  };

  const getResume: RequestHandler = async (req, res) => {
    const resume = await profileService.getLatestResume(getAuthenticatedUserId(req));
    res.status(200).json({ resume });
  };

  const repairClassification: RequestHandler = async (req, res) => {
    const report = await profileService.repairClassification(getAuthenticatedUserId(req));
    res.status(200).json({ report });
  };

  // Media
  const listMedia: RequestHandler = async (req, res) => {
    const media = await profileService.listMedia(getAuthenticatedUserId(req));
    res.status(200).json({ media });
  };

  const createMedia: RequestHandler = async (req, res) => {
    const media = await profileService.createMedia(getAuthenticatedUserId(req), req.body);
    res.status(201).json({ media });
  };

  const deleteMedia: RequestHandler = async (req, res) => {
    await profileService.deleteMedia(getAuthenticatedUserId(req), getValidatedIdParam(res));
    res.status(204).send();
  };

  // Professional Links
  const listLinks: RequestHandler = async (req, res) => {
    const links = await profileService.listLinks(getAuthenticatedUserId(req));
    res.status(200).json({ links });
  };

  const createLink: RequestHandler = async (req, res) => {
    const link = await profileService.createLink(getAuthenticatedUserId(req), req.body);
    res.status(201).json({ link });
  };

  const updateLink: RequestHandler = async (req, res) => {
    const link = await profileService.updateLink(
      getAuthenticatedUserId(req),
      getValidatedIdParam(res, "Professional link"),
      req.body,
    );
    res.status(200).json({ link });
  };

  const reorderLinks: RequestHandler = async (req, res) => {
    const links = await profileService.reorderLinks(
      getAuthenticatedUserId(req),
      req.body.orderedIds,
    );
    res.status(200).json({ links });
  };

  const deleteLink: RequestHandler = async (req, res) => {
    await profileService.deleteLink(
      getAuthenticatedUserId(req),
      getValidatedIdParam(res, "Professional link"),
    );
    res.status(204).send();
  };

  // Skills
  const listSkills: RequestHandler = async (req, res) => {
    const skills = await profileService.listSkills(getAuthenticatedUserId(req));
    res.status(200).json({ skills });
  };

  const createSkill: RequestHandler = async (req, res) => {
    const skill = await profileService.createSkill(getAuthenticatedUserId(req), req.body.name);
    res.status(201).json({ skill });
  };

  const updateSkill: RequestHandler = async (req, res) => {
    const skill = await profileService.updateSkill(
      getAuthenticatedUserId(req),
      getValidatedIdParam(res),
      req.body.name,
    );
    res.status(200).json({ skill });
  };

  const deleteSkill: RequestHandler = async (req, res) => {
    await profileService.deleteSkill(getAuthenticatedUserId(req), getValidatedIdParam(res));
    res.status(204).send();
  };

  // Education
  const listEducation: RequestHandler = async (req, res) => {
    const education = await profileService.listEducation(getAuthenticatedUserId(req));
    res.status(200).json({ education });
  };

  const createEducation: RequestHandler = async (req, res) => {
    const education = await profileService.createEducation(getAuthenticatedUserId(req), req.body);
    res.status(201).json({ education });
  };

  const updateEducation: RequestHandler = async (req, res) => {
    const education = await profileService.updateEducation(
      getAuthenticatedUserId(req),
      getValidatedIdParam(res),
      req.body,
    );
    res.status(200).json({ education });
  };

  const deleteEducation: RequestHandler = async (req, res) => {
    await profileService.deleteEducation(getAuthenticatedUserId(req), getValidatedIdParam(res));
    res.status(204).send();
  };

  // Projects
  const listProjects: RequestHandler = async (req, res) => {
    const projects = await profileService.listProjects(getAuthenticatedUserId(req));
    res.status(200).json({ projects });
  };

  const createProject: RequestHandler = async (req, res) => {
    const project = await profileService.createProject(getAuthenticatedUserId(req), req.body);
    res.status(201).json({ project });
  };

  const updateProject: RequestHandler = async (req, res) => {
    const project = await profileService.updateProject(
      getAuthenticatedUserId(req),
      getValidatedIdParam(res),
      req.body,
    );
    res.status(200).json({ project });
  };

  const deleteProject: RequestHandler = async (req, res) => {
    await profileService.deleteProject(getAuthenticatedUserId(req), getValidatedIdParam(res));
    res.status(204).send();
  };

  // Experience
  const listExperience: RequestHandler = async (req, res) => {
    const experience = await profileService.listExperience(getAuthenticatedUserId(req));
    res.status(200).json({ experience });
  };

  const createExperience: RequestHandler = async (req, res) => {
    const experience = await profileService.createExperience(getAuthenticatedUserId(req), req.body);
    res.status(201).json({ experience });
  };

  const updateExperience: RequestHandler = async (req, res) => {
    const experience = await profileService.updateExperience(
      getAuthenticatedUserId(req),
      getValidatedIdParam(res),
      req.body,
    );
    res.status(200).json({ experience });
  };

  const deleteExperience: RequestHandler = async (req, res) => {
    await profileService.deleteExperience(getAuthenticatedUserId(req), getValidatedIdParam(res));
    res.status(204).send();
  };

  return {
    getProfile,
    updateProfile,
    uploadResume,
    getResume,
    repairClassification,
    listMedia,
    createMedia,
    deleteMedia,
    listLinks,
    createLink,
    updateLink,
    reorderLinks,
    deleteLink,
    listSkills,
    createSkill,
    updateSkill,
    deleteSkill,
    listEducation,
    createEducation,
    updateEducation,
    deleteEducation,
    listProjects,
    createProject,
    updateProject,
    deleteProject,
    listExperience,
    createExperience,
    updateExperience,
    deleteExperience,
  };
}

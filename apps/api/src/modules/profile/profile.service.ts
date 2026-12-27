import type {
  CareerProfileResponse,
  CreateEducationRequest,
  CreateExperienceRequest,
  CreateProfessionalLinkRequest,
  CreateProfileMediaRequest,
  CreateProjectRequest,
  EducationDTO,
  ExperienceDTO,
  ProfessionalLinkDTO,
  ProfileMediaDTO,
  ProjectDTO,
  ResumeDTO,
  SkillDTO,
  UpdateEducationRequest,
  UpdateExperienceRequest,
  UpdateProfessionalLinkRequest,
  UpdateProfileRequest,
  UpdateProjectRequest,
} from "@applyflow/shared";
import type {
  EducationEntity,
  ExperienceEntity,
  ProfessionalLinkEntity,
  ProfileMediaEntity,
  ProfileRepository,
  ProjectEntity,
  ResumeEntity,
  SkillEntity,
} from "../../repositories/contracts.js";
import { AppError } from "../../utils/appError.js";
import type { ResumeStorage } from "../../utils/fileStorage.js";
import {
  extractPdfDocumentData,
  parseResumeText,
  type ParsedResumeData,
} from "../../utils/resumeParser.js";
import {
  enqueuePendingResumeDeletion,
  retryPendingResumeDeletions,
} from "../../utils/resumeCleanup.js";
import { repairUserProfileRecords, type ProfileRepairReport } from "./profileRepair.js";

function toDateOrNull(value: string | null | undefined): Date | null {
  if (!value) return null;
  return new Date(value);
}

function toSkillDTO(entity: SkillEntity): SkillDTO {
  return { id: entity.id, userId: entity.userId, name: entity.name };
}

function toEducationDTO(entity: EducationEntity): EducationDTO {
  return {
    id: entity.id,
    userId: entity.userId,
    institution: entity.institution,
    degree: entity.degree,
    fieldOfStudy: entity.fieldOfStudy,
    startDate: entity.startDate ? entity.startDate.toISOString() : null,
    endDate: entity.endDate ? entity.endDate.toISOString() : null,
    description: entity.description,
  };
}

function toProjectDTO(entity: ProjectEntity): ProjectDTO {
  return {
    id: entity.id,
    userId: entity.userId,
    name: entity.name,
    description: entity.description,
    technologies: entity.technologies,
    projectUrl: entity.projectUrl,
    githubUrl: entity.githubUrl,
  };
}

function toExperienceDTO(entity: ExperienceEntity): ExperienceDTO {
  return {
    id: entity.id,
    userId: entity.userId,
    company: entity.company,
    designation: entity.designation,
    description: entity.description,
    startDate: entity.startDate ? entity.startDate.toISOString() : null,
    endDate: entity.endDate ? entity.endDate.toISOString() : null,
  };
}

function toResumeDTO(entity: ResumeEntity): ResumeDTO {
  return {
    id: entity.id,
    userId: entity.userId,
    fileUrl: entity.fileUrl,
    extractedText: entity.extractedText,
    uploadedAt: entity.uploadedAt.toISOString(),
  };
}

function toMediaDTO(entity: ProfileMediaEntity): ProfileMediaDTO {
  return {
    id: entity.id,
    userId: entity.userId,
    type: entity.type,
    title: entity.title,
    mediaUrl: entity.mediaUrl,
  };
}

function toLinkDTO(entity: ProfessionalLinkEntity): ProfessionalLinkDTO {
  return {
    id: entity.id,
    userId: entity.userId,
    label: entity.label,
    url: entity.url,
    description: entity.description,
    category: entity.category,
    isActive: entity.isActive,
    sortOrder: entity.sortOrder,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

export class ProfileService {
  constructor(
    private readonly repo: ProfileRepository,
    private readonly storage: ResumeStorage,
  ) {}

  async getProfile(userId: string): Promise<CareerProfileResponse> {
    const data = await this.repo.getFullProfile(userId);
    if (!data) {
      throw new AppError(404, "USER_NOT_FOUND", "User account was not found");
    }

    return {
      user: {
        id: data.user.id,
        name: data.user.name,
        email: data.user.email,
        authProvider: data.user.authProvider,
      },
      profile: data.profile
        ? {
            id: data.profile.id,
            userId: data.profile.userId,
            summary: data.profile.summary,
            preferredRoles: data.profile.preferredRoles,
            location: data.profile.location,
            availability: data.profile.availability,
            createdAt: data.profile.createdAt.toISOString(),
            updatedAt: data.profile.updatedAt.toISOString(),
          }
        : null,
      skills: data.skills.map(toSkillDTO),
      education: data.education.map(toEducationDTO),
      projects: data.projects.map(toProjectDTO),
      experience: data.experience.map(toExperienceDTO),
      resume: data.resume ? toResumeDTO(data.resume) : null,
      media: data.media.map(toMediaDTO),
      links: data.links.map(toLinkDTO),
    };
  }

  async updateProfile(userId: string, input: UpdateProfileRequest) {
    const updated = await this.repo.upsertProfile(userId, input.summary, input.name, {
      preferredRoles: input.preferredRoles,
      location: input.location,
      availability: input.availability,
    });
    return {
      user: {
        id: updated.user.id,
        name: updated.user.name,
        email: updated.user.email,
        authProvider: updated.user.authProvider,
      },
      profile: {
        id: updated.profile.id,
        userId: updated.profile.userId,
        summary: updated.profile.summary,
        preferredRoles: updated.profile.preferredRoles,
        location: updated.profile.location,
        availability: updated.profile.availability,
        createdAt: updated.profile.createdAt.toISOString(),
        updatedAt: updated.profile.updatedAt.toISOString(),
      },
    };
  }

  // Skills
  async listSkills(userId: string): Promise<SkillDTO[]> {
    return (await this.repo.listSkills(userId)).map(toSkillDTO);
  }

  async createSkill(userId: string, name: string): Promise<SkillDTO> {
    return toSkillDTO(await this.repo.createSkill(userId, name));
  }

  async updateSkill(userId: string, id: string, name: string): Promise<SkillDTO> {
    const updated = await this.repo.updateSkill(userId, id, name);
    if (!updated) throw new AppError(404, "SKILL_NOT_FOUND", "Skill not found");
    return toSkillDTO(updated);
  }

  async deleteSkill(userId: string, id: string): Promise<void> {
    const deleted = await this.repo.deleteSkill(userId, id);
    if (!deleted) throw new AppError(404, "SKILL_NOT_FOUND", "Skill not found");
  }

  // Education
  async listEducation(userId: string): Promise<EducationDTO[]> {
    return (await this.repo.listEducation(userId)).map(toEducationDTO);
  }

  async createEducation(userId: string, input: CreateEducationRequest): Promise<EducationDTO> {
    const created = await this.repo.createEducation(userId, {
      institution: input.institution,
      degree: input.degree,
      fieldOfStudy: input.fieldOfStudy,
      startDate: toDateOrNull(input.startDate),
      endDate: toDateOrNull(input.endDate),
      description: input.description ?? null,
    });
    return toEducationDTO(created);
  }

  async updateEducation(
    userId: string,
    id: string,
    input: UpdateEducationRequest,
  ): Promise<EducationDTO> {
    const patch: Partial<Omit<EducationEntity, "id" | "userId">> = {};
    if (input.institution !== undefined) patch.institution = input.institution;
    if (input.degree !== undefined) patch.degree = input.degree;
    if (input.fieldOfStudy !== undefined) patch.fieldOfStudy = input.fieldOfStudy;
    if (input.startDate !== undefined) patch.startDate = toDateOrNull(input.startDate);
    if (input.endDate !== undefined) patch.endDate = toDateOrNull(input.endDate);
    if (input.description !== undefined) patch.description = input.description ?? null;

    const updated = await this.repo.updateEducation(userId, id, patch);
    if (!updated) throw new AppError(404, "EDUCATION_NOT_FOUND", "Education record not found");
    return toEducationDTO(updated);
  }

  async deleteEducation(userId: string, id: string): Promise<void> {
    const deleted = await this.repo.deleteEducation(userId, id);
    if (!deleted) throw new AppError(404, "EDUCATION_NOT_FOUND", "Education record not found");
  }

  // Projects
  async listProjects(userId: string): Promise<ProjectDTO[]> {
    return (await this.repo.listProjects(userId)).map(toProjectDTO);
  }

  async createProject(userId: string, input: CreateProjectRequest): Promise<ProjectDTO> {
    const created = await this.repo.createProject(userId, {
      name: input.name,
      description: input.description,
      technologies: input.technologies ?? [],
      projectUrl: input.projectUrl ?? null,
      githubUrl: input.githubUrl ?? null,
    });
    return toProjectDTO(created);
  }

  async updateProject(
    userId: string,
    id: string,
    input: UpdateProjectRequest,
  ): Promise<ProjectDTO> {
    const patch: Partial<Omit<ProjectEntity, "id" | "userId">> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = input.description;
    if (input.technologies !== undefined) patch.technologies = input.technologies;
    if (input.projectUrl !== undefined) patch.projectUrl = input.projectUrl ?? null;
    if (input.githubUrl !== undefined) patch.githubUrl = input.githubUrl ?? null;

    const updated = await this.repo.updateProject(userId, id, patch);
    if (!updated) throw new AppError(404, "PROJECT_NOT_FOUND", "Project not found");
    return toProjectDTO(updated);
  }

  async deleteProject(userId: string, id: string): Promise<void> {
    const deleted = await this.repo.deleteProject(userId, id);
    if (!deleted) throw new AppError(404, "PROJECT_NOT_FOUND", "Project not found");
  }

  // Experience
  async listExperience(userId: string): Promise<ExperienceDTO[]> {
    return (await this.repo.listExperience(userId)).map(toExperienceDTO);
  }

  async createExperience(userId: string, input: CreateExperienceRequest): Promise<ExperienceDTO> {
    const created = await this.repo.createExperience(userId, {
      company: input.company,
      designation: input.designation,
      description: input.description,
      startDate: toDateOrNull(input.startDate),
      endDate: toDateOrNull(input.endDate),
    });
    return toExperienceDTO(created);
  }

  async updateExperience(
    userId: string,
    id: string,
    input: UpdateExperienceRequest,
  ): Promise<ExperienceDTO> {
    const patch: Partial<Omit<ExperienceEntity, "id" | "userId">> = {};
    if (input.company !== undefined) patch.company = input.company;
    if (input.designation !== undefined) patch.designation = input.designation;
    if (input.description !== undefined) patch.description = input.description;
    if (input.startDate !== undefined) patch.startDate = toDateOrNull(input.startDate);
    if (input.endDate !== undefined) patch.endDate = toDateOrNull(input.endDate);

    const updated = await this.repo.updateExperience(userId, id, patch);
    if (!updated) throw new AppError(404, "EXPERIENCE_NOT_FOUND", "Experience record not found");
    return toExperienceDTO(updated);
  }

  async deleteExperience(userId: string, id: string): Promise<void> {
    const deleted = await this.repo.deleteExperience(userId, id);
    if (!deleted) throw new AppError(404, "EXPERIENCE_NOT_FOUND", "Experience record not found");
  }

  // Resume upload & parsing
  async uploadResume(
    userId: string,
    fileBuffer: Buffer,
  ): Promise<{
    resume: ResumeDTO;
    parsed: ParsedResumeData;
  }> {
    const { text: extractedText, lineLinks } = await extractPdfDocumentData(fileBuffer);
    const parsed = parseResumeText(extractedText, lineLinks);
    const fileUrl = await this.storage.savePdf(userId, fileBuffer);

    let savedResumeId: string | null = null;
    try {
      const existingFull = await this.repo.getFullProfile(userId);
      const previousResumes = this.repo.listResumes
        ? await this.repo.listResumes(userId)
        : existingFull?.resume
          ? [existingFull.resume]
          : [];

      const resume = await this.repo.saveResume(userId, {
        fileUrl,
        extractedText,
      });
      savedResumeId = resume.id;

      // Do not overwrite a manually edited summary; only populate when empty.
      const existingSummary = existingFull?.profile?.summary?.trim() ?? "";
      if (parsed.summary && !existingSummary) {
        await this.repo.upsertProfile(userId, parsed.summary);
      }

      const normKey = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();

      const existingSkills = new Set(
        (existingFull?.skills ?? []).map((skill) => normKey(skill.name)),
      );
      for (const skillName of parsed.skills) {
        const key = normKey(skillName);
        if (key && !existingSkills.has(key)) {
          try {
            await this.repo.createSkill(userId, skillName);
          } catch (skillError) {
            if (!(skillError instanceof AppError && skillError.code === "CONFLICT")) {
              throw skillError;
            }
          }
          existingSkills.add(key);
        }
      }

      const existingEduKeys = new Set(
        (existingFull?.education ?? []).map((edu) =>
          `${normKey(edu.institution)}|${normKey(edu.degree)}|${normKey(edu.fieldOfStudy)}`,
        ),
      );
      for (const edu of parsed.education) {
        const key = `${normKey(edu.institution)}|${normKey(edu.degree)}|${normKey(edu.fieldOfStudy)}`;
        if (!existingEduKeys.has(key)) {
          await this.repo.createEducation(userId, edu);
          existingEduKeys.add(key);
        }
      }

      const existingProjectsByKey = new Map(
        (existingFull?.projects ?? []).map((proj) => [normKey(proj.name), proj]),
      );
      for (const proj of parsed.projects) {
        const key = normKey(proj.name);
        const existingProj = existingProjectsByKey.get(key);
        if (!existingProj) {
          const created = await this.repo.createProject(userId, proj);
          existingProjectsByKey.set(key, created);
        } else if (
          (!existingProj.githubUrl && proj.githubUrl) ||
          (!existingProj.projectUrl && proj.projectUrl)
        ) {
          await this.repo.updateProject(userId, existingProj.id, {
            githubUrl: existingProj.githubUrl ?? proj.githubUrl,
            projectUrl: existingProj.projectUrl ?? proj.projectUrl,
          });
        }
      }

      const existingExperienceKeys = new Set(
        (existingFull?.experience ?? []).map(
          (exp) => `${normKey(exp.company)}|${normKey(exp.designation)}`,
        ),
      );
      for (const exp of parsed.experience) {
        const key = `${normKey(exp.company)}|${normKey(exp.designation)}`;
        if (!existingExperienceKeys.has(key)) {
          await this.repo.createExperience(userId, exp);
          existingExperienceKeys.add(key);
        }
      }

      // Only delete previous resume records and files AFTER the replacement is safely persisted.
      for (const oldResume of previousResumes) {
        if (oldResume.id === resume.id) continue;
        if (this.repo.deleteResume) {
          await this.repo.deleteResume(userId, oldResume.id);
        }
        if (oldResume.fileUrl && oldResume.fileUrl !== fileUrl) {
          try {
            await this.storage.deleteFile(oldResume.fileUrl, userId);
          } catch (cleanupError) {
            enqueuePendingResumeDeletion(userId, oldResume.fileUrl, cleanupError);
          }
        }
      }

      // Best-effort retry for any previously queued cleanup owned by this user.
      await retryPendingResumeDeletions(this.storage, userId);

      return {
        resume: toResumeDTO(resume),
        parsed,
      };
    } catch (error) {
      if (savedResumeId && this.repo.deleteResume) {
        try {
          await this.repo.deleteResume(userId, savedResumeId);
        } catch {
          // Best-effort DB rollback; still clean up the orphaned PDF file below.
        }
      }
      try {
        await this.storage.deleteFile(fileUrl, userId);
      } catch (cleanupError) {
        enqueuePendingResumeDeletion(userId, fileUrl, cleanupError);
      }
      throw error;
    }
  }

  async getLatestResume(userId: string): Promise<ResumeDTO | null> {
    const resume = await this.repo.getLatestResume(userId);
    return resume ? toResumeDTO(resume) : null;
  }

  async repairClassification(userId: string): Promise<ProfileRepairReport> {
    return repairUserProfileRecords(userId, this.repo, this.storage);
  }

  // Media
  async listMedia(userId: string): Promise<ProfileMediaDTO[]> {
    return (await this.repo.listMedia(userId)).map(toMediaDTO);
  }

  async createMedia(userId: string, input: CreateProfileMediaRequest): Promise<ProfileMediaDTO> {
    return toMediaDTO(await this.repo.createMedia(userId, input));
  }

  async deleteMedia(userId: string, id: string): Promise<void> {
    const deleted = await this.repo.deleteMedia(userId, id);
    if (!deleted) throw new AppError(404, "MEDIA_NOT_FOUND", "Media item not found");
  }

  // Professional Links
  async listLinks(userId: string): Promise<ProfessionalLinkDTO[]> {
    return (await this.repo.listLinks(userId)).map(toLinkDTO);
  }

  async createLink(
    userId: string,
    input: CreateProfessionalLinkRequest,
  ): Promise<ProfessionalLinkDTO> {
    const created = await this.repo.createLink(userId, {
      label: input.label,
      url: input.url,
      description: input.description ?? null,
      category: input.category,
      isActive: input.isActive,
      sortOrder: input.sortOrder,
    });
    return toLinkDTO(created);
  }

  async updateLink(
    userId: string,
    id: string,
    input: UpdateProfessionalLinkRequest,
  ): Promise<ProfessionalLinkDTO> {
    const patch: Parameters<ProfileRepository["updateLink"]>[2] = {};
    if (input.label !== undefined) patch.label = input.label;
    if (input.url !== undefined) patch.url = input.url;
    if (input.description !== undefined) patch.description = input.description ?? null;
    if (input.category !== undefined) patch.category = input.category;
    if (input.isActive !== undefined) patch.isActive = input.isActive;
    if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;

    const updated = await this.repo.updateLink(userId, id, patch);
    if (!updated) throw new AppError(404, "LINK_NOT_FOUND", "Professional link not found");
    return toLinkDTO(updated);
  }

  async reorderLinks(userId: string, orderedIds: string[]): Promise<ProfessionalLinkDTO[]> {
    return (await this.repo.reorderLinks(userId, orderedIds)).map(toLinkDTO);
  }

  async deleteLink(userId: string, id: string): Promise<void> {
    const deleted = await this.repo.deleteLink(userId, id);
    if (!deleted) throw new AppError(404, "LINK_NOT_FOUND", "Professional link not found");
  }
}

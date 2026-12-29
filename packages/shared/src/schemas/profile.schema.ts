import { z } from "zod";
import type { AuthProvider } from "./auth.schema.js";

const optionalUrlSchema = z
  .string()
  .trim()
  .url("Enter a valid URL starting with http:// or https://")
  .refine(
    (value) => value.startsWith("http://") || value.startsWith("https://"),
    "URL must use http:// or https://",
  )
  .nullable()
  .optional();

const optionalDateStringSchema = z
  .string()
  .trim()
  .refine(
    (value) => /^\d{4}-\d{2}-\d{2}/.test(value) && !Number.isNaN(Date.parse(value)),
    "Enter a valid ISO date string",
  )
  .nullable()
  .optional();

export const idParamSchema = z.object({
  id: z.string().trim().min(1, "Resource ID is required").max(128),
});

export const profileMediaTypeSchema = z.enum(["INTRO_VIDEO", "PROJECT_VIDEO"]);
export type ProfileMediaType = z.infer<typeof profileMediaTypeSchema>;

export const PROFESSIONAL_LINK_CATEGORIES = [
  "RESUME",
  "PORTFOLIO",
  "GITHUB",
  "LINKEDIN",
  "LEETCODE",
  "CODEFORCES",
  "GEEKSFORGEEKS",
  "WEBSITE",
  "INTRO_VIDEO",
  "WALKTHROUGH_VIDEO",
  "CUSTOM",
] as const;

export const professionalLinkCategorySchema = z.enum(PROFESSIONAL_LINK_CATEGORIES);
export type ProfessionalLinkCategory = z.infer<typeof professionalLinkCategorySchema>;

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  summary: z.string().trim().max(4000),
  preferredRoles: z.array(z.string().trim().min(1).max(80)).max(10).optional(),
  location: z.string().trim().max(160).nullable().optional(),
  availability: z.string().trim().max(160).nullable().optional(),
});
export type UpdateProfileRequest = z.infer<typeof updateProfileSchema>;

const safeHttpUrlSchema = z
  .string()
  .trim()
  .url("Enter a valid URL starting with http:// or https://")
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "URL must use http:// or https://");

export const createProfessionalLinkSchema = z.object({
  label: z.string().trim().min(1, "Label is required").max(80),
  url: safeHttpUrlSchema.refine((v) => v.length <= 1000, "URL must be at most 1000 characters"),
  description: z.string().trim().max(300).nullable().optional(),
  category: professionalLinkCategorySchema.default("CUSTOM"),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});
export type CreateProfessionalLinkRequest = z.infer<typeof createProfessionalLinkSchema>;

export const updateProfessionalLinkSchema = z
  .object({
    label: z.string().trim().min(1, "Label is required").max(80).optional(),
    url: safeHttpUrlSchema
      .refine((v) => v.length <= 1000, "URL must be at most 1000 characters")
      .optional(),
    description: z.string().trim().max(300).nullable().optional(),
    category: professionalLinkCategorySchema.optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
export type UpdateProfessionalLinkRequest = z.infer<typeof updateProfessionalLinkSchema>;

export const reorderProfessionalLinksSchema = z.object({
  orderedIds: z.array(z.string().trim().min(1).max(128)).min(1).max(100),
});
export type ReorderProfessionalLinksRequest = z.infer<typeof reorderProfessionalLinksSchema>;

export const createSkillSchema = z.object({
  name: z.string().trim().min(1, "Skill name is required").max(80),
});
export type CreateSkillRequest = z.infer<typeof createSkillSchema>;

export const updateSkillSchema = createSkillSchema;
export type UpdateSkillRequest = z.infer<typeof updateSkillSchema>;

export const createEducationSchema = z.object({
  institution: z.string().trim().min(2, "Institution is required").max(200),
  degree: z.string().trim().min(1, "Degree is required").max(120),
  fieldOfStudy: z.string().trim().min(1, "Field of study is required").max(150),
  startDate: optionalDateStringSchema,
  endDate: optionalDateStringSchema,
  description: z.string().trim().max(2000).nullable().optional(),
});
export type CreateEducationRequest = z.infer<typeof createEducationSchema>;

export const updateEducationSchema = createEducationSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "Provide at least one field to update",
);
export type UpdateEducationRequest = z.infer<typeof updateEducationSchema>;

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, "Project name is required").max(160),
  description: z.string().trim().min(1, "Description is required").max(3000),
  technologies: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  projectUrl: optionalUrlSchema,
  githubUrl: optionalUrlSchema,
});
export type CreateProjectRequest = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().min(1).max(3000).optional(),
    technologies: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    projectUrl: optionalUrlSchema,
    githubUrl: optionalUrlSchema,
  })
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
export type UpdateProjectRequest = z.infer<typeof updateProjectSchema>;

export const createExperienceSchema = z.object({
  company: z.string().trim().min(1, "Company is required").max(160),
  designation: z.string().trim().min(1, "Designation is required").max(160),
  description: z.string().trim().min(1, "Description is required").max(3000),
  startDate: optionalDateStringSchema,
  endDate: optionalDateStringSchema,
});
export type CreateExperienceRequest = z.infer<typeof createExperienceSchema>;

export const updateExperienceSchema = createExperienceSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "Provide at least one field to update",
);
export type UpdateExperienceRequest = z.infer<typeof updateExperienceSchema>;

export const createProfileMediaSchema = z.object({
  type: profileMediaTypeSchema,
  title: z.string().trim().min(1, "Title is required").max(160),
  mediaUrl: z
    .string()
    .trim()
    .url("Enter a valid media URL")
    .refine(
      (value) => value.startsWith("http://") || value.startsWith("https://"),
      "Media URL must use http:// or https://",
    ),
});
export type CreateProfileMediaRequest = z.infer<typeof createProfileMediaSchema>;

export interface SkillDTO {
  id: string;
  userId: string;
  name: string;
}

export interface EducationDTO {
  id: string;
  userId: string;
  institution: string;
  degree: string;
  fieldOfStudy: string;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
}

export interface ProjectDTO {
  id: string;
  userId: string;
  name: string;
  description: string;
  technologies: string[];
  projectUrl: string | null;
  githubUrl: string | null;
}

export interface ExperienceDTO {
  id: string;
  userId: string;
  company: string;
  designation: string;
  description: string;
  startDate: string | null;
  endDate: string | null;
}

export interface ResumeDTO {
  id: string;
  userId: string;
  fileUrl: string;
  extractedText: string;
  uploadedAt: string;
}

export interface ProfileMediaDTO {
  id: string;
  userId: string;
  type: ProfileMediaType;
  title: string;
  mediaUrl: string;
}

export interface ProfessionalLinkDTO {
  id: string;
  userId: string;
  label: string;
  url: string;
  description: string | null;
  category: ProfessionalLinkCategory;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CareerProfileResponse {
  user: {
    id: string;
    name: string;
    email: string;
    authProvider: AuthProvider;
  };
  profile: {
    id: string;
    userId: string;
    summary: string;
    preferredRoles: string[];
    location: string | null;
    availability: string | null;
    createdAt: string;
    updatedAt: string;
  } | null;
  skills: SkillDTO[];
  education: EducationDTO[];
  projects: ProjectDTO[];
  experience: ExperienceDTO[];
  resume: ResumeDTO | null;
  media: ProfileMediaDTO[];
  links: ProfessionalLinkDTO[];
}

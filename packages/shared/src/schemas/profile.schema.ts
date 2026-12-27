import { z } from "zod";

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
  .refine((value) => !Number.isNaN(Date.parse(value)), "Enter a valid ISO date string")
  .nullable()
  .optional();

export const idParamSchema = z.object({
  id: z.string().trim().min(1, "Resource ID is required").max(128),
});

export const profileMediaTypeSchema = z.enum(["INTRO_VIDEO", "PROJECT_VIDEO"]);
export type ProfileMediaType = z.infer<typeof profileMediaTypeSchema>;

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  summary: z.string().trim().max(4000),
});
export type UpdateProfileRequest = z.infer<typeof updateProfileSchema>;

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

export interface CareerProfileResponse {
  user: {
    id: string;
    name: string;
    email: string;
    authProvider: "EMAIL" | "GOOGLE";
  };
  profile: {
    id: string;
    userId: string;
    summary: string;
    createdAt: string;
    updatedAt: string;
  } | null;
  skills: SkillDTO[];
  education: EducationDTO[];
  projects: ProjectDTO[];
  experience: ExperienceDTO[];
  resume: ResumeDTO | null;
  media: ProfileMediaDTO[];
}

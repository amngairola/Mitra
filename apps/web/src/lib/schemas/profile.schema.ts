import { z } from "zod";

const optionalUrlSchema = z
  .string()
  .trim()
  .refine(
    (value) => !value || /^https?:\/\/.+/.test(value),
    "Enter a valid URL starting with http:// or https://",
  );

export const educationItemSchema = z.object({
  id: z.string(),
  institution: z.string().trim().min(2, "Institution is required"),
  degree: z.string().trim().min(2, "Degree is required"),
  fieldOfStudy: z.string().trim().min(2, "Field of study is required"),
  startYear: z.string().trim().min(4, "Start year required"),
  endYear: z.string().trim().min(4, "End year required"),
  highlights: z.string().trim().optional(),
});

export const projectItemSchema = z.object({
  id: z.string(),
  title: z.string().trim().min(2, "Project title is required"),
  role: z.string().trim().min(2, "Role is required"),
  techStack: z.string().trim().min(2, "List key technologies"),
  summary: z.string().trim().min(10, "Add a concise summary"),
  url: optionalUrlSchema.optional(),
});

export const experienceItemSchema = z.object({
  id: z.string(),
  company: z.string().trim().min(1, "Company is required"),
  role: z.string().trim().min(2, "Role is required"),
  type: z.enum(["internship", "full_time", "part_time", "freelance"]),
  startDate: z.string().trim().min(2, "Start date required"),
  endDate: z.string().trim().min(2, "End date required"),
  description: z.string().trim().min(10, "Add key responsibilities or achievements"),
});

export const projectVideoSchema = z.object({
  id: z.string(),
  title: z.string().trim().min(2, "Video label is required"),
  url: z.string().trim().min(1, "URL is required").refine((v) => /^https?:\/\/.+/.test(v), "Invalid URL"),
});

export const careerProfileSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required"),
  email: z.string().trim().email("Enter a valid email address"),
  headline: z.string().trim().min(4, "Add a concise headline"),
  location: z.string().trim().min(2, "Location is required"),
  summary: z.string().trim().min(30, "Professional summary should be at least 30 characters"),
  skills: z.array(z.string().trim().min(1)).min(1, "Add at least one skill"),
  education: z.array(educationItemSchema),
  projects: z.array(projectItemSchema),
  experience: z.array(experienceItemSchema),
  introVideoUrl: optionalUrlSchema,
  projectVideoUrls: z.array(projectVideoSchema),
});

export type CareerProfileFormValues = z.infer<typeof careerProfileSchema>;

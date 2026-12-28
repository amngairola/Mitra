import { z } from "zod";

export const jobSourceTypeSchema = z.enum(["SCREENSHOT", "TEXT", "URL", "MANUAL"]);
export type JobSourceType = z.infer<typeof jobSourceTypeSchema>;

export const jobStatusSchema = z.enum([
  "SAVED",
  "READY_TO_APPLY",
  "APPLIED",
  "INTERVIEW",
  "OFFER",
  "REJECTED",
  "WITHDRAWN",
  "ARCHIVED",
]);
export type JobStatus = z.infer<typeof jobStatusSchema>;

export const jobEmailStatusSchema = z.enum(["NOT_SENT", "DRAFT", "SENT"]);
export type JobEmailStatus = z.infer<typeof jobEmailStatusSchema>;

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null));

const optionalHttpUrlSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((value) => (value && value.length > 0 ? value : null))
  .refine(
    (value) => !value || /^https?:\/\/.+/i.test(value),
    "Enter a valid URL starting with http:// or https://",
  );

export const createJobSchema = z.object({
  company: z.string().trim().min(1, "Company name is required").max(160),
  role: z.string().trim().min(1, "Role / job title is required").max(200),
  description: z.string().trim().min(1, "Job description is required").max(20000),
  location: optionalTrimmedString(200),
  employmentType: optionalTrimmedString(100),
  experienceLevel: optionalTrimmedString(100),
  salaryRange: optionalTrimmedString(120),
  jobUrl: optionalHttpUrlSchema,
  sourceType: jobSourceTypeSchema.default("MANUAL"),
  status: jobStatusSchema.default("SAVED"),
});
export type CreateJobRequest = z.infer<typeof createJobSchema>;

export const updateJobSchema = z
  .object({
    company: z.string().trim().min(1).max(160).optional(),
    role: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().min(1).max(20000).optional(),
    location: optionalTrimmedString(200),
    employmentType: optionalTrimmedString(100),
    experienceLevel: optionalTrimmedString(100),
    salaryRange: optionalTrimmedString(120),
    jobUrl: optionalHttpUrlSchema,
    sourceType: jobSourceTypeSchema.optional(),
    status: jobStatusSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
export type UpdateJobRequest = z.infer<typeof updateJobSchema>;

export const updateJobStatusSchema = z.object({
  status: jobStatusSchema,
});
export type UpdateJobStatusRequest = z.infer<typeof updateJobStatusSchema>;

export const listJobsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
  search: z.string().trim().max(200).optional(),
  status: jobStatusSchema.optional(),
  sort: z.enum(["newest", "oldest"]).default("newest"),
});
export type ListJobsQuery = z.infer<typeof listJobsQuerySchema>;

export const extractJobTextSchema = z.object({
  text: z.string().trim().min(20, "Paste at least 20 characters of job description text").max(40000),
});
export type ExtractJobTextRequest = z.infer<typeof extractJobTextSchema>;

export const extractJobUrlSchema = z.object({
  url: z
    .string()
    .trim()
    .url("Enter a valid URL starting with http:// or https://")
    .refine(
      (value) => /^https?:\/\//i.test(value),
      "Only http:// and https:// URLs are allowed",
    ),
});
export type ExtractJobUrlRequest = z.infer<typeof extractJobUrlSchema>;

export interface JobRecruiterContactDTO {
  name: string;
  email: string;
  phone: string;
  linkedinUrl: string;
}

export interface JobExtractedDetailsDTO {
  workMode: string;
  minExperienceYears: number | null;
  maxExperienceYears: number | null;
  requiredSkills: string[];
  preferredSkills: string[];
  responsibilities: string[];
  qualifications: string[];
  educationRequirements: string[];
  applicationUrl: string;
  applicationDeadline: string;
  recruiterContact: JobRecruiterContactDTO | null;
  additionalNotes: string[];
}

export interface JobDTO {
  id: string;
  userId: string;
  company: string;
  role: string;
  description: string;
  location: string | null;
  employmentType: string | null;
  experienceLevel: string | null;
  salaryRange: string | null;
  jobUrl: string | null;
  sourceType: JobSourceType;
  status: JobStatus;
  extractedDetails?: JobExtractedDetailsDTO;
  emailStatus?: JobEmailStatus;
  emailDraftCount?: number;
  emailSentCount?: number;
  lastEmailAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExtractedJobData extends JobExtractedDetailsDTO {
  company: string;
  role: string;
  description: string;
  location: string;
  employmentType: string;
  experienceLevel: string;
  salaryRange: string;
  jobUrl: string;
  rawText: string;
  sourceType: JobSourceType;
}

export interface PaginatedJobsResponse {
  jobs: JobDTO[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  statusCounts: Record<JobStatus, number>;
}

export const JOB_STATUS_VALUES: ReadonlyArray<JobStatus> = [
  "SAVED",
  "READY_TO_APPLY",
  "APPLIED",
  "INTERVIEW",
  "OFFER",
  "REJECTED",
  "WITHDRAWN",
  "ARCHIVED",
];

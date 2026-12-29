import { z } from "zod";

export const referralSourceTypeSchema = z.enum(["SCREENSHOT", "TEXT", "MANUAL"]);
export type ReferralSourceType = z.infer<typeof referralSourceTypeSchema>;

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null));

const optionalEmailSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((value) => (value && value.length > 0 ? value.toLowerCase() : null))
  .refine(
    (value) => !value || z.string().email().max(255).safeParse(value).success,
    "Enter a valid email address",
  );

const optionalLinkedInUrlSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((value) => (value && value.length > 0 ? value : null))
  .refine(
    (value) => !value || /^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/.+/i.test(value),
    "Enter a valid LinkedIn URL (https://linkedin.com/in/...)",
  );

export const createReferralSchema = z.object({
  name: z.string().trim().min(1, "Contact name is required").max(160),
  company: z.string().trim().min(1, "Company name is required").max(160),
  designation: optionalTrimmedString(160),
  email: optionalEmailSchema,
  linkedinUrl: optionalLinkedInUrlSchema,
  notes: optionalTrimmedString(2000),
  sourceType: referralSourceTypeSchema.default("MANUAL"),
});
export type CreateReferralRequest = z.infer<typeof createReferralSchema>;

export const updateReferralSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    company: z.string().trim().min(1).max(160).optional(),
    designation: optionalTrimmedString(160),
    email: optionalEmailSchema,
    linkedinUrl: optionalLinkedInUrlSchema,
    notes: optionalTrimmedString(2000),
    sourceType: referralSourceTypeSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
export type UpdateReferralRequest = z.infer<typeof updateReferralSchema>;

export const listReferralsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
  search: z.string().trim().max(200).optional(),
  company: z.string().trim().max(160).optional(),
});
export type ListReferralsQuery = z.infer<typeof listReferralsQuerySchema>;

export const extractReferralTextSchema = z.object({
  text: z.string().trim().min(5, "Paste at least 5 characters of contact text").max(10000),
});
export type ExtractReferralTextRequest = z.infer<typeof extractReferralTextSchema>;

export interface ReferralContactDTO {
  id: string;
  userId: string;
  name: string;
  company: string;
  designation: string | null;
  email: string | null;
  linkedinUrl: string | null;
  notes: string | null;
  sourceType: ReferralSourceType;
  createdAt: string;
  updatedAt: string;
}

export interface ExtractedReferralData {
  name: string;
  company: string;
  designation: string;
  email: string;
  linkedinUrl: string;
  notes: string;
  rawText: string;
  sourceType: ReferralSourceType;
}

export interface PaginatedReferralsResponse {
  referrals: ReferralContactDTO[];
  companies: string[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export type DuplicateMatchReason = "EMAIL" | "LINKEDIN_URL" | "COMPANY_AND_NAME";

export interface DuplicateReferralConflictPayload {
  error: {
    code: "DUPLICATE_REFERRAL";
    message: string;
    matchReason: DuplicateMatchReason;
    existingContact: Pick<
      ReferralContactDTO,
      "id" | "name" | "company" | "designation" | "email" | "linkedinUrl" | "notes"
    >;
  };
}

export const referralSuggestionsQuerySchema = z.object({
  company: z.string().trim().min(1, "Company name is required").max(160),
  role: z.string().trim().max(200).optional(),
  jobId: z.string().trim().max(128).optional(),
  limit: z.coerce.number().int().min(1).max(25).default(15),
});
export type ReferralSuggestionsQuery = z.infer<typeof referralSuggestionsQuerySchema>;

export type ReferralSuggestionMatchType = "exact_company" | "company_match";

export interface ReferralSuggestionDTO {
  id: string;
  name: string;
  company: string;
  designation: string | null;
  email: string | null;
  linkedinUrl: string | null;
  notes: string | null;
  sourceType: ReferralSourceType;
  matchType: ReferralSuggestionMatchType;
  matchReasons: string[];
  score: number;
}

export interface ReferralSuggestionsResponse {
  company: string;
  suggestions: ReferralSuggestionDTO[];
  total: number;
}
